"""Site inspector: fetch a page safely on the server, analyse it, and score how safe it looks.

The user's browser never visits the page. The server fetches it once (see safe_fetch), runs nothing
on it, and combines:
  reputation (Safe Browsing / VirusTotal / reviewed feed), connection and TLS, domain facts and age
  (RDAP), page content (multilingual scam lexicon, brand claims), forms (credential, card and OTP
  harvesting), technical tricks (obfuscation, hidden iframes, meta refresh) and an AI assessment.

Rules:
- Deterministic evidence decides. The AI opinion is advisory: it can move the score by a bounded
  amount and can never make a site "dangerous" on its own.
- Evidence that could not be collected is reported as unavailable, never counted as safe.
- Weights are engineering defaults, not validated probabilities.
"""
from __future__ import annotations

import asyncio
import logging
import re
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Literal
from urllib.parse import urljoin, urlsplit

import httpx
from pydantic import BaseModel, Field

from app.services.gemini import GeminiUnavailable, grounded
from app.services.identity import claimed_organizations
from app.services.lexicon import FINANCIAL_RULES, SOCIAL_RULES, Rule, _r, excerpt_around
from app.services.safe_fetch import FetchResult, fetch_page
from app.services.url_analysis import RESTRICTED_SUFFIXES, UrlFacts, UrlRejected, analyze_url, is_official, lookup_targets

log = logging.getLogger("fraudx.inspector")

# ---------------------------------------------------------------- HTML parsing

_SKIP_TEXT = {"script", "style", "noscript", "template", "svg", "head"}
_VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


class _PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.meta: dict[str, str] = {}
        self.meta_refresh: str | None = None
        self.text_parts: list[str] = []
        self.forms: list[dict] = []
        self.inputs_outside_forms: list[dict] = []
        self.scripts_external: list[str] = []
        self.inline_scripts: list[str] = []
        self.iframes: list[dict] = []
        self.links: list[str] = []
        self.images = 0
        self.icons: list[str] = []
        self._stack: list[str] = []
        self._in_title = False
        self._in_script = False
        self._script_buf: list[str] = []
        self._form: dict | None = None

    def _skipping(self) -> bool:
        return any(t in _SKIP_TEXT for t in self._stack)

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag not in _VOID:
            self._stack.append(tag)
        if tag == "title":
            self._in_title = True
        elif tag == "meta":
            name = (a.get("name") or a.get("property") or a.get("http-equiv") or "").lower()
            if name == "refresh":
                self.meta_refresh = a.get("content", "")
            elif name:
                self.meta[name] = a.get("content", "")[:300]
        elif tag == "script":
            if a.get("src"):
                self.scripts_external.append(a["src"])
            else:
                self._in_script, self._script_buf = True, []
        elif tag == "iframe":
            style = a.get("style", "").replace(" ", "").lower()
            hidden = ("display:none" in style or "visibility:hidden" in style or a.get("width") in ("0", "1")
                      or a.get("height") in ("0", "1") or "hidden" in a)
            self.iframes.append({"src": a.get("src", ""), "hidden": hidden})
        elif tag == "a" and a.get("href"):
            self.links.append(a["href"].strip())
        elif tag == "img":
            self.images += 1
        elif tag == "link" and "icon" in a.get("rel", "").lower() and a.get("href"):
            self.icons.append(a["href"])
        elif tag == "form":
            self._form = {"action": a.get("action", ""), "method": (a.get("method") or "get").lower(), "inputs": []}
            self.forms.append(self._form)
        elif tag in ("input", "select", "textarea"):
            field = {"type": (a.get("type") or ("text" if tag == "input" else tag)).lower(),
                     "name": (a.get("name") or a.get("id") or "")[:60].lower(),
                     "placeholder": a.get("placeholder", "")[:80].lower(),
                     "autocomplete": a.get("autocomplete", "").lower()}
            (self._form["inputs"] if self._form is not None else self.inputs_outside_forms).append(field)

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "script" and self._in_script:
            self._in_script = False
            self.inline_scripts.append("".join(self._script_buf)[:200_000])
        elif tag == "form":
            self._form = None
        if tag in self._stack:
            while self._stack and self._stack.pop() != tag:
                pass

    def handle_data(self, data):
        if self._in_script:
            self._script_buf.append(data)
            return
        if self._in_title:
            self.title += data
            return
        if not self._skipping():
            s = data.strip()
            if s:
                self.text_parts.append(s)


# ---------------------------------------------------------------- lexicon (web additions)

WEB_RULES: list[Rule] = [
    _r("wallet_seed_request", "social_engineering", "web_wallet", 0.85, [
        r"seed phrase", r"recovery phrase", r"secret phrase", r"private key", r"(?:12|24)[- ]word", r"connect (?:your )?wallet", r"validate (?:your )?wallet",
        r"wallet (?:sync|synchroni[sz]ation|rectification)"],
       "Asks for a crypto wallet seed phrase or private key, which no legitimate service needs."),
    _r("account_verification_lure", "social_engineering", "web_verify", 0.55, [
        r"verify (?:your )?(?:account|identity|details)", r"confirm (?:your )?(?:account|identity|details|password)", r"update (?:your )?(?:kyc|pan|aadhaar)",
        r"kyc (?:update|verification|pending|expired)", r"re-?activate (?:your )?account", r"unusual (?:sign[- ]in|activity)", r"account (?:locked|limited|on hold)"],
       "Asks the visitor to verify or re-activate an account, a common phishing pretext."),
    _r("apk_download", "social_engineering", "web_apk", 0.7, [r"download (?:the |our )?(?:app )?apk", r"\.apk\b", r"install (?:the )?apk", r"allow unknown sources"],
       "Pushes an Android APK download from outside the Play Store."),
    _r("gambling_or_betting", "financial", "web_gamble", 0.45, [
        r"online (?:casino|betting)", r"betting (?:tips|id)", r"satta", r"matka", r"colou?r prediction", r"aviator (?:game|predictor)", r"win real (?:cash|money)"],
       "Gambling or prediction-game content, frequently linked to fraud in India."),
    _r("task_scam", "financial", "web_task", 0.65, [
        r"(?:like|rate|review) (?:videos?|products?|hotels?) (?:and|&) earn", r"earn (?:rs\.?|₹|inr)?\s?\d+ (?:per|a) (?:day|task)", r"daily (?:income|earning) of",
        r"work from home .{0,30}(?:earn|income)", r"part[- ]time job .{0,30}(?:earn|daily)"],
       "Task or part-time job offer pattern used in 'pay to unlock earnings' scams."),
]

ALL_RULES = SOCIAL_RULES + FINANCIAL_RULES + WEB_RULES

_OBFUSCATION = [
    ("eval", re.compile(r"\beval\s*\(")),
    ("atob", re.compile(r"\batob\s*\(")),
    ("unescape", re.compile(r"\bunescape\s*\(")),
    ("fromCharCode", re.compile(r"String\.fromCharCode\s*\(")),
    ("document.write", re.compile(r"document\.write\s*\(")),
    ("long_base64", re.compile(r"[A-Za-z0-9+/]{400,}={0,2}")),
    ("hex_escapes", re.compile(r"(?:\\x[0-9a-fA-F]{2}){40,}")),
]
_DEVTOOLS_BLOCK = re.compile(r"(?:contextmenu|keydown)[^;]{0,120}(?:preventDefault|return false)|debugger\s*;", re.I)

_SECURITY_HEADERS = {
    "strict-transport-security": "HSTS",
    "content-security-policy": "Content-Security-Policy",
    "x-frame-options": "X-Frame-Options",
    "x-content-type-options": "X-Content-Type-Options",
    "referrer-policy": "Referrer-Policy",
    "permissions-policy": "Permissions-Policy",
}

_PASSWORD_HINT = re.compile(r"pass(?:word|wd|code)?|pwd|pin\b|mpin|upi ?pin", re.I)
_CARD_HINT = re.compile(r"card ?(?:no|num)|cardnumber|cc-?num|cvv|cvc|expiry|exp-?(?:month|year|date)|cc-exp", re.I)
_OTP_HINT = re.compile(r"\botp\b|one[- ]time|verification code|sms code|one-time-code", re.I)
_ID_HINT = re.compile(r"aadha?ar|\bpan\b|pan ?(?:no|number|card)|ssn|account ?(?:no|number)|ifsc", re.I)


def _registrable(host: str) -> str:
    try:
        return analyze_url(f"https://{host}/").registrable_domain
    except UrlRejected:
        return host


def _classify_field(f: dict) -> str | None:
    hay = " ".join((f["name"], f["placeholder"], f["autocomplete"]))
    if f["type"] == "password" or _PASSWORD_HINT.search(hay):
        return "password"
    if _CARD_HINT.search(hay) or f["autocomplete"].startswith("cc-"):
        return "card"
    if _OTP_HINT.search(hay):
        return "otp"
    if _ID_HINT.search(hay):
        return "identity"
    if f["type"] == "email" or "email" in hay:
        return "email"
    if f["type"] == "tel" or re.search(r"phone|mobile", hay):
        return "phone"
    return None


def analyze_html(html: str, page_url: str) -> dict:
    p = _PageParser()
    try:
        p.feed(html)
        p.close()
    except Exception as e:  # malformed markup: keep what was parsed
        log.info("html parse stopped early: %s", type(e).__name__)
    text = re.sub(r"\s+", " ", " ".join(p.text_parts)).strip()
    page_reg = _registrable(urlsplit(page_url).hostname or "")

    def _host_of(u: str) -> str | None:
        try:
            return urlsplit(urljoin(page_url, u)).hostname
        except ValueError:
            return None

    # Links
    internal = external = empty = js = 0
    ext_domains: dict[str, int] = {}
    for href in p.links[:600]:
        low = href.lower()
        if low in ("", "#") or low.startswith("#"):
            empty += 1
            continue
        if low.startswith("javascript:"):
            js += 1
            continue
        if low.startswith(("mailto:", "tel:", "whatsapp:", "sms:")):
            continue
        h = _host_of(href)
        if not h:
            continue
        reg = _registrable(h)
        if reg == page_reg:
            internal += 1
        else:
            external += 1
            ext_domains[reg] = ext_domains.get(reg, 0) + 1

    # Forms
    forms_out = []
    all_fields = [(f, i) for i, form in enumerate(p.forms) for f in form["inputs"]] + [(f, -1) for f in p.inputs_outside_forms]
    kinds: dict[str, int] = {}
    for f, _ in all_fields:
        k = _classify_field(f)
        if k:
            kinds[k] = kinds.get(k, 0) + 1
    for form in p.forms[:20]:
        action = form["action"].strip()
        target = urljoin(page_url, action) if action else page_url
        th = _host_of(action) if action else urlsplit(page_url).hostname
        fk = sorted({k for k in (_classify_field(f) for f in form["inputs"]) if k})
        forms_out.append({
            "method": form["method"], "action": target[:200],
            "actionExternal": bool(th) and _registrable(th) != page_reg,
            "actionInsecure": target.lower().startswith("http://"),
            "fieldCount": len(form["inputs"]), "sensitiveFields": fk,
        })

    # Scripts and obfuscation
    ext_script_domains = sorted({_registrable(h) for h in (_host_of(s) for s in p.scripts_external) if h} - {page_reg})
    inline = "\n".join(p.inline_scripts)
    obf = {name: len(rx.findall(inline)) for name, rx in _OBFUSCATION}
    obf = {k: v for k, v in obf.items() if v}

    refresh_target = None
    if p.meta_refresh:
        m = re.search(r"url\s*=\s*['\"]?([^'\";]+)", p.meta_refresh, re.I)
        refresh_target = urljoin(page_url, m.group(1).strip()) if m else None

    # Keywords
    hits: dict[str, dict] = {}
    for rule in ALL_RULES:
        matches = list(rule.pattern.finditer(text))
        if matches:
            m0 = matches[0]
            hits[rule.indicator] = {"indicator": rule.indicator, "group": rule.group, "severity": rule.severity, "count": len(matches),
                                    "terms": sorted({m.group(0).lower() for m in matches})[:6],
                                    "excerpt": excerpt_around(text, m0.start(), m0.group(0), 70)[:220], "explanation": rule.explanation}

    return {
        "title": re.sub(r"\s+", " ", p.title).strip()[:200],
        "description": p.meta.get("description") or p.meta.get("og:description") or "",
        "siteName": p.meta.get("og:site_name", ""),
        "generator": p.meta.get("generator", ""),
        "text": text,
        "wordCount": len(text.split()),
        "links": {"total": len(p.links), "internal": internal, "external": external, "empty": empty, "javascript": js,
                  "topExternalDomains": sorted(ext_domains.items(), key=lambda x: -x[1])[:8]},
        "forms": forms_out,
        "fieldKinds": kinds,
        "scripts": {"external": len(p.scripts_external), "inline": len(p.inline_scripts), "thirdPartyDomains": ext_script_domains[:12]},
        "iframes": {"total": len(p.iframes), "hidden": sum(1 for f in p.iframes if f["hidden"]),
                    "domains": sorted({_registrable(h) for h in (_host_of(f["src"]) for f in p.iframes if f["src"]) if h})[:8]},
        "obfuscation": obf,
        "blocksInspection": bool(_DEVTOOLS_BLOCK.search(inline)),
        "metaRefresh": refresh_target,
        "images": p.images,
        "keywordHits": sorted(hits.values(), key=lambda h: -h["severity"] * min(h["count"], 3)),
    }


# ---------------------------------------------------------------- domain registration (RDAP)

async def rdap_lookup(domain: str, timeout: float = 6.0) -> dict:
    """Registration facts from the public RDAP bootstrap (rdap.org). Never raises."""
    if not domain or "." not in domain:
        return {"status": "unavailable", "reason": "no_domain"}
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True, trust_env=False,
                                     headers={"Accept": "application/rdap+json", "User-Agent": "NOXIS-SiteInspector/1.0"}) as c:
            r = await c.get(f"https://rdap.org/domain/{domain}")
        if r.status_code == 404:
            return {"status": "not_found"}
        if r.status_code != 200:
            return {"status": "unavailable", "reason": f"http_{r.status_code}"}
        data = r.json()
    except Exception as e:
        return {"status": "unavailable", "reason": type(e).__name__}

    def _date(action: str) -> str | None:
        for ev in data.get("events", []):
            if ev.get("eventAction") == action and ev.get("eventDate"):
                return ev["eventDate"]
        return None

    registrar = None
    for ent in data.get("entities", []):
        if "registrar" in (ent.get("roles") or []):
            for item in (ent.get("vcardArray") or [None, []])[1]:
                if item and item[0] == "fn":
                    registrar = item[3]
    created, expires = _date("registration"), _date("expiration")
    out: dict = {"status": "ok", "registrar": registrar, "created": created, "expires": expires,
                 "updated": _date("last changed"), "statuses": (data.get("status") or [])[:6]}
    now = datetime.now(timezone.utc)
    for key, val in (("ageDays", created), ("expiresInDays", expires)):
        if val:
            try:
                d = datetime.fromisoformat(val.replace("Z", "+00:00"))
                out[key] = (now - d).days if key == "ageDays" else (d - now).days
            except ValueError:
                pass
    return out


# ---------------------------------------------------------------- AI assessment

class AiReason(BaseModel):
    title: str = Field(max_length=120)
    detail: str = Field(max_length=500)
    severity: Literal["info", "low", "medium", "high"]
    excerpt: str | None = Field(default=None, max_length=300, description="Exact quote from the page text that supports this reason, if any.")


class AiAssessment(BaseModel):
    verdict: Literal["dangerous", "suspicious", "caution", "likely_safe", "insufficient_evidence"]
    confidence: float = Field(ge=0, le=1)
    siteType: str = Field(max_length=80, description="What kind of site this is, e.g. bank login page, online shop, news, crypto investment, parked domain.")
    purpose: str = Field(max_length=300, description="What the page is trying to get the visitor to do.")
    impersonatedBrand: str | None = Field(default=None, max_length=80, description="Brand the page pretends to be WITHOUT being hosted on that brand's official domain. Null for a brand's own site.")
    summary: str = Field(max_length=900)
    reasons: list[AiReason] = Field(default_factory=list, max_length=8)
    advice: list[str] = Field(default_factory=list, max_length=5)


AI_TASK = (
    "You are reviewing a web page that a user asked NOXIS to check before visiting it. The page was fetched on a server; "
    "the user has NOT opened it. Using ONLY the facts and the page text provided, decide whether visiting it or entering "
    "information on it is risky. Consider: does the domain match the organisation the page claims to be; does it ask for "
    "passwords, OTPs, card numbers, UPI PINs, Aadhaar/PAN or wallet seed phrases; urgency, threats, prizes or "
    "too-good-to-be-true returns; whether it looks like a normal legitimate site. A legitimate brand's own official domain "
    "asking users to log in is normal. Do not call a site dangerous just because it has a login form. "
    "Use 'insufficient_evidence' when the text is too short or generic to judge. Quote excerpts exactly from the page text. "
    "Write for a non-technical person in plain English."
)


async def ai_assess(gemini, facts_block: str, page_text: str, timeout: float = 30) -> tuple[AiAssessment | None, str | None]:
    if gemini is None or not getattr(gemini, "enabled", False):
        return None, "not_configured"
    try:
        res = await asyncio.wait_for(gemini.generate_json(AI_TASK, AiAssessment, page_text[:12000] or "(no visible text)", context=facts_block), timeout=timeout)
    except GeminiUnavailable as e:
        return None, str(e) or "unavailable"
    except asyncio.TimeoutError:
        return None, "timeout"
    except Exception as e:
        log.warning("site AI assessment failed: %s", type(e).__name__)
        return None, type(e).__name__
    for r in res.reasons:
        if r.excerpt and not grounded(r.excerpt, page_text):
            r.excerpt = None  # never show a quote the page does not contain
    if res.impersonatedBrand and res.impersonatedBrand.lower() not in page_text.lower() and res.impersonatedBrand.lower() not in facts_block.lower():
        res.impersonatedBrand = None
    return res, None


# ---------------------------------------------------------------- scoring

CATEGORY_LABELS = {
    "reputation": "Threat intelligence",
    "connection": "Connection & TLS",
    "domain": "Domain",
    "content": "Page content",
    "forms": "Data collection",
    "technical": "Technical tricks",
    "ai": "AI assessment",
}
_SEV_POINTS = {"info": 0, "low": 10, "medium": 25, "high": 50, "critical": 90}


class _Signals:
    def __init__(self) -> None:
        self.items: list[dict] = []

    def add(self, category: str, severity: str, title: str, detail: str, evidence: str | None = None, positive: bool = False) -> None:
        self.items.append({"category": category, "severity": severity, "title": title, "detail": detail,
                           **({"evidence": evidence} if evidence else {}), **({"positive": True} if positive else {})})

    def score(self, category: str) -> int:
        pts = sorted((_SEV_POINTS[s["severity"]] for s in self.items if s["category"] == category and not s.get("positive")), reverse=True)
        # Strongest signal counts fully, the rest with diminishing weight.
        total = sum(p * (0.5 ** i) for i, p in enumerate(pts))
        return int(min(100, round(total)))


def _verdict(risk: int) -> str:
    if risk >= 80:
        return "dangerous"
    if risk >= 55:
        return "suspicious"
    if risk >= 30:
        return "caution"
    return "likely_safe"


VERDICT_TEXT = {
    "dangerous": "Do not visit this website and do not enter any information on it.",
    "suspicious": "Strong warning signs. Avoid this website unless you can confirm it through an official source.",
    "caution": "Some warning signs. Be careful, and do not enter passwords, OTPs or payment details.",
    "likely_safe": "No significant warning signs were found. This is not a guarantee; stay alert.",
    "unknown": "NOXIS could not collect enough evidence to judge this website. Treat it as unverified.",
}


# ---------------------------------------------------------------- main entry point

async def inspect_site(raw_url: str, *, reputation=None, convex=None, gemini=None, gateway=None,
                       lookup_indicators=None, ai_timeout: float = 30) -> dict:
    t0 = time.perf_counter()
    facts = analyze_url(raw_url)  # raises UrlRejected for unusable input
    sig = _Signals()
    limitations: list[str] = []
    timings: dict[str, int] = {}

    if not facts.eligible_for_lookup and facts.ineligible_reason in ("PRIVATE_NETWORK_TARGET", "CREDENTIALS_IN_URL"):
        fetch_task = None
    else:
        fetch_task = asyncio.create_task(fetch_page(facts.normalized))

    async def _rep(f: UrlFacts) -> tuple[list, dict]:
        if reputation is None:
            return [], {"verdict": "UNKNOWN", "status": "not_configured", "sources": []}
        ind_task = lookup_indicators(convex, lookup_targets(f)) if lookup_indicators else asyncio.sleep(0, result=[])
        try:
            return await asyncio.wait_for(asyncio.gather(ind_task, reputation.check(f, timeout=8, deep=True)), timeout=10)
        except asyncio.TimeoutError:
            return [], {"verdict": "UNKNOWN", "status": "unavailable", "sources": []}

    t = time.perf_counter()
    rep_task = asyncio.create_task(_rep(facts))
    rdap_task = asyncio.create_task(rdap_lookup(facts.registrable_domain)) if facts.registrable_domain and not facts.is_ip else None
    fetch: FetchResult | None = await fetch_task if fetch_task else None
    timings["fetchMs"] = int((time.perf_counter() - t) * 1000)

    # ----- redirects / final destination
    final_facts = facts
    redirect_chain = []
    if fetch is not None:
        for h in fetch.hops:
            redirect_chain.append({"url": h.url[:300], "status": h.status, "host": urlsplit(h.url).hostname})
        if fetch.final_url and fetch.final_url != facts.normalized:
            try:
                final_facts = analyze_url(fetch.final_url)
            except UrlRejected:
                pass
    cross_domain = final_facts.registrable_domain != facts.registrable_domain
    final_rep_task = asyncio.create_task(_rep(final_facts)) if cross_domain else None

    indicators, rep = await rep_task
    if final_rep_task:
        ind2, rep2 = await final_rep_task
        indicators = indicators + ind2
        order = {"VERIFIED_MALICIOUS": 3, "SUSPICIOUS": 2, "NO_THREAT_DETECTED": 1, "UNKNOWN": 0}
        if order.get(rep2.get("verdict"), 0) > order.get(rep.get("verdict"), 0):
            rep = {**rep2, "sources": rep.get("sources", []) + rep2.get("sources", [])}
        else:
            rep = {**rep, "sources": rep.get("sources", []) + rep2.get("sources", [])}
    rdap = await rdap_task if rdap_task else {"status": "unavailable", "reason": "ip_or_no_domain"}
    origin_rdap = rdap
    if cross_domain and final_facts.registrable_domain and not final_facts.is_ip:
        rdap = await rdap_lookup(final_facts.registrable_domain)
    timings["reputationMs"] = int((time.perf_counter() - t) * 1000)

    # ----- reputation signals
    rep_verdict = rep.get("verdict", "UNKNOWN")
    rep_available = rep.get("status") == "ok" or bool(indicators)
    sources = [{"provider": s.get("provider"), "verdict": s.get("verdict"), "status": s.get("status"),
                "detail": s.get("displayNotice") or s.get("detail")} for s in rep.get("sources", [])]
    for ind in indicators:
        sev = "critical" if ind.get("verdict") == "VERIFIED_MALICIOUS" else "high"
        sig.add("reputation", sev, "Listed in the reviewed NOXIS scam feed",
                f"{ind.get('target')} matches a reviewed indicator ({ind.get('source')})" + (" [synthetic seed data]" if ind.get("synthetic") else ""))
    if rep_verdict == "VERIFIED_MALICIOUS":
        names = ", ".join(sorted({s["provider"] for s in sources if s.get("verdict") == "VERIFIED_MALICIOUS" and s.get("provider")})) or "a threat-intelligence provider"
        sig.add("reputation", "critical", "Flagged as malicious by threat intelligence", f"Reported as malicious by {names}.")
    elif rep_verdict == "SUSPICIOUS":
        sig.add("reputation", "high", "Flagged as suspicious by threat intelligence", "At least one security vendor reports this URL as suspicious.")
    elif rep.get("status") == "ok":
        sig.add("reputation", "info", "Not on known threat lists",
                "Google Safe Browsing" + (" and VirusTotal" if any(s.get("provider") == "virustotal" and s.get("status") == "ok" for s in sources) else "")
                + " have no record of this URL. New scam sites are often not listed yet, so this alone does not mean safe.", positive=True)
    else:
        limitations.append(f"Threat-intelligence lookup was unavailable ({rep.get('status', 'unknown')}); this is not counted as safe.")

    # ----- URL / domain structure
    fetched_ok = fetch is not None and fetch.status is not None
    for ind in facts.indicators + ([i for i in final_facts.indicators if i not in facts.indicators] if cross_domain else []):
        if ind["type"] == "no_tls" and fetched_ok:
            continue  # the connection check reports what the server actually served
        if ind.get("informational"):
            sig.add("domain", "info", "Official domain", ind["detail"], positive=True)
            continue
        s = ind["severity"]
        sev = "critical" if s >= 0.85 else "high" if s >= 0.55 else "medium" if s >= 0.3 else "low"
        sig.add("domain", sev, ind["type"].replace("_", " ").capitalize(), ind["detail"])
    official = is_official(final_facts.registrable_domain)
    if final_facts.suffix in RESTRICTED_SUFFIXES:
        official = True
        sig.add("domain", "info", "RBI-restricted bank domain",
                f"'.{final_facts.suffix}' can only be registered by regulated Indian banks or financial institutions.", positive=True)
    age_days = rdap.get("ageDays") if rdap.get("status") == "ok" else None
    if rdap.get("status") == "ok" and "ageDays" in rdap:
        age = rdap["ageDays"]
        if age < 30:
            sig.add("domain", "high", "Brand-new domain", f"Registered {age} days ago. Most scam sites are only days or weeks old.")
        elif age < 180:
            sig.add("domain", "medium", "Recently registered domain", f"Registered {age} days ago (under 6 months).")
        elif age < 365:
            sig.add("domain", "low", "Domain under a year old", f"Registered {age} days ago.")
        else:
            sig.add("domain", "info", "Established domain", f"Registered {age // 365} years ago.", positive=True)
        if rdap.get("expiresInDays") is not None and rdap["expiresInDays"] < 60 and age < 400:
            sig.add("domain", "low", "Short registration", f"Registration expires in {rdap['expiresInDays']} days; throwaway domains are often registered for one year.")
    elif not facts.is_ip:
        limitations.append(f"Domain registration data (RDAP) was unavailable ({rdap.get('reason') or rdap.get('status')}).")

    # ----- connection / TLS
    page: dict | None = None
    fetch_info: dict = {"status": "not_fetched"}
    if fetch is None:
        limitations.append("The page was not fetched: " + ("the address points to a private or local network." if facts.ineligible_reason == "PRIVATE_NETWORK_TARGET" else "the URL embeds credentials."))
        sig.add("connection", "high", "Unsafe address", facts.ineligible_reason or "not fetchable")
    elif fetch.blocked:
        fetch_info = {"status": "blocked", "reason": fetch.error}
        sig.add("connection", "high", "Points to a private or reserved network",
                "The domain resolves to an internal, local or reserved IP address, which public websites do not do. NOXIS did not connect to it.")
        limitations.append("The page content was not analysed because the destination is not on the public internet.")
    elif fetch.error and fetch.status is None:
        fetch_info = {"status": "failed", "reason": fetch.error, "elapsedMs": fetch.elapsed_ms}
        dns = fetch.error.startswith("connect_failed") and ("nodename" in fetch.error or "dns" in fetch.error or "not known" in fetch.error)
        sig.add("connection", "medium" if dns else "low", "Site did not respond" if not dns else "Domain does not resolve",
                ("The domain has no working DNS record. Scam domains are often taken down quickly; a live link to a dead domain is suspicious."
                 if dns else f"NOXIS could not load the page ({fetch.error.split(':')[0].replace('_', ' ')})."))
        limitations.append("The page content could not be analysed because the site could not be loaded.")
    else:
        fetch_info = {"status": "ok", "httpStatus": fetch.status, "contentType": fetch.content_type.split(";")[0][:60],
                      "bytes": len(fetch.body), "truncated": fetch.truncated, "elapsedMs": fetch.elapsed_ms, "serverIp": fetch.peer_ip,
                      "server": fetch.headers.get("server", "")[:60], "finalUrl": (fetch.final_url or "")[:300]}
        final_scheme = urlsplit(fetch.final_url or facts.normalized).scheme
        if final_scheme != "https":
            sig.add("connection", "medium", "No encryption (HTTP)", "The page is served without HTTPS, so anything typed into it can be read or changed in transit.")
        tls = fetch.tls or {}
        if tls.get("valid") is False:
            sig.add("connection", "high", "Invalid security certificate",
                    f"The HTTPS certificate failed verification ({tls.get('error', 'unknown error')}). Browsers show a full-page warning for this.")
        elif tls.get("valid"):
            exp = tls.get("expiresInDays")
            if exp is not None and exp < 7:
                sig.add("connection", "low", "Certificate about to expire", f"The certificate expires in {exp} days.")
            sig.add("connection", "info", "Valid HTTPS certificate", f"Issued by {tls.get('issuer') or 'a trusted authority'}. Note: scam sites get free certificates too.", positive=True)
        if cross_domain:
            if official or (age_days is not None and age_days >= 365):
                rsev = "low"
            elif age_days is not None and age_days < 180:
                rsev = "high"
            else:
                rsev = "medium"
            note = f" The destination is {'an official domain' if official else f'{age_days // 365} years old' if age_days and age_days >= 365 else f'{age_days} days old' if age_days is not None else 'of unknown age'}."
            sig.add("connection", rsev, "Redirects to a different website",
                    f"{facts.registrable_domain} sends visitors on to {final_facts.registrable_domain}." + note)
        if len(fetch.hops) > 3:
            sig.add("connection", "low", "Long redirect chain", f"{len(fetch.hops) - 1} redirects before the final page.")
        if fetch.error == "too_many_redirects":
            sig.add("connection", "medium", "Redirect loop", "The site redirected too many times; NOXIS stopped following it.")
        if fetch.status and fetch.status >= 400:
            limitations.append(f"The site answered with HTTP {fetch.status}; the page may be an error page, so content signals are limited.")
        missing = [label for h, label in _SECURITY_HEADERS.items() if h not in fetch.headers]
        fetch_info["securityHeaders"] = {label: (h in fetch.headers) for h, label in _SECURITY_HEADERS.items()}
        if final_scheme == "https" and len(missing) >= 5:
            sig.add("connection", "low", "Few security headers", "The site sets almost none of the standard browser security headers (" + ", ".join(missing[:4]) + ").")

        ctype = fetch.content_type.lower()
        path = urlsplit(fetch.final_url or "").path.lower()
        if path.endswith(".apk") or "android.package-archive" in ctype:
            sig.add("content", "critical", "Downloads an Android app (APK)", "The link delivers an APK file directly. Fake banking and KYC apps are spread this way.")
        elif any(path.endswith(e) for e in (".exe", ".msi", ".scr", ".bat", ".js", ".vbs", ".dmg", ".zip", ".rar")) or "octet-stream" in ctype or "x-msdownload" in ctype:
            sig.add("content", "high", "Delivers a file download", f"The link downloads a file ({ctype.split(';')[0] or path.rsplit('/', 1)[-1]}) instead of showing a page.")
        elif "html" in ctype or fetch.body.lstrip()[:15].lower().startswith((b"<!doctype", b"<html")):
            enc = "utf-8"
            m = re.search(r"charset=([\w-]+)", ctype)
            if m:
                enc = m.group(1)
            try:
                html = fetch.body.decode(enc, errors="replace")
            except LookupError:
                html = fetch.body.decode("utf-8", errors="replace")
            page = await asyncio.to_thread(analyze_html, html, fetch.final_url or facts.normalized)
        else:
            limitations.append(f"The page is not HTML ({ctype.split(';')[0] or 'unknown type'}), so content analysis was skipped.")

    # ----- page content, forms, technical
    claims: list[dict] = []
    if page is not None:
        text = page["text"]
        if page["wordCount"] < 15:
            sig.add("content", "low", "Almost no visible text",
                    "The page shows very little text without JavaScript. Parked, placeholder and some phishing kits look like this.")
            limitations.append("Very little readable text was found (the page may need JavaScript, which NOXIS never runs).")
        # A brand counts against the site only when the page presents itself as that brand (title / site name /
        # description), or names it in the body while collecting sensitive data. Normal pages mention Google,
        # Microsoft or UIDAI all the time.
        sensitive = set(page["fieldKinds"]) & {"password", "card", "otp", "identity"}
        presented = claimed_organizations(" ".join((page["title"], page["siteName"], page["description"])))
        claims = list(presented)
        for c in claimed_organizations(text[:6000]):
            if c["organization"] not in {x["organization"] for x in claims}:
                claims.append(c)
        considered = claims if sensitive else presented
        mismatched = [] if official else [c for c in considered if final_facts.registrable_domain not in {_registrable(d) for d in c["officialDomains"]}]
        for c in mismatched[:3]:
            sev = "critical" if sensitive else "medium"
            sig.add("content", sev, f"Mentions {c['organization']} but is not its official site",
                    f"The page names {c['organization']} (official: {', '.join(c['officialDomains'][:2])}) but is hosted on {final_facts.registrable_domain}."
                    + (" It also asks for sensitive information." if sev == "critical" else ""), evidence=c["matchedText"])
        # Long-established sites (and official ones) often carry this wording in safety notices,
        # so it only counts as minor there unless another check flags the site.
        established = official or (age_days is not None and age_days >= 730 and rep_verdict not in ("VERIFIED_MALICIOUS", "SUSPICIOUS") and not indicators)
        for h in page["keywordHits"][:10]:
            sev = "high" if h["severity"] >= 0.75 else "medium" if h["severity"] >= 0.5 else "low"
            if established and not mismatched:
                sev = "low"
            sig.add("content", sev, h["indicator"].replace("_", " ").capitalize(), h["explanation"], evidence=h["excerpt"])

        kinds = page["fieldKinds"]
        if "password" in kinds:
            sev = "info" if official else ("critical" if mismatched else "medium" if (rdap.get("ageDays") or 9999) < 180 else "low")
            sig.add("forms", sev, "Asks for a password or PIN",
                    "A password or PIN field is present." + (" The page is on the brand's official domain." if official else " Only enter passwords on sites you reached yourself, not through a link."))
        if "card" in kinds:
            sig.add("forms", "low" if official else "high", "Asks for card details", "Fields for card number, CVV or expiry are present.")
        if "otp" in kinds:
            sig.add("forms", "low" if official else "high", "Asks for an OTP", "A one-time password field is present. Never share an OTP that someone else asks you to enter.")
        if "identity" in kinds:
            sig.add("forms", "low" if official else "medium", "Asks for identity or bank numbers", "Fields for Aadhaar, PAN, bank account or IFSC are present.")
        for f in page["forms"]:
            if f["sensitiveFields"] and f["actionExternal"]:
                sig.add("forms", "high", "Sends form data to another website",
                        f"A form with {', '.join(f['sensitiveFields'])} fields submits to {urlsplit(f['action']).hostname}.")
            if f["sensitiveFields"] and f["actionInsecure"]:
                sig.add("forms", "high", "Sends sensitive data unencrypted", "A form with sensitive fields submits over plain HTTP.")

        if page["obfuscation"]:
            heavy = sum(page["obfuscation"].values())
            sig.add("technical", "medium" if heavy >= 3 or "long_base64" in page["obfuscation"] else "low", "Obfuscated JavaScript",
                    "Inline scripts use techniques that hide code: " + ", ".join(f"{k} ×{v}" for k, v in page["obfuscation"].items()) + ".")
        if page["blocksInspection"]:
            sig.add("technical", "medium", "Blocks right-click or inspection", "The page disables right-click or developer tools, a trick used to hide phishing kits.")
        if page["iframes"]["hidden"]:
            sig.add("technical", "medium", "Hidden frames", f"{page['iframes']['hidden']} invisible iframe(s) load other content.")
        if page["metaRefresh"]:
            rh = urlsplit(page["metaRefresh"]).hostname
            if rh and _registrable(rh) != final_facts.registrable_domain:
                sig.add("technical", "medium", "Automatic redirect to another site", f"The page automatically forwards visitors to {rh}.")
        lk = page["links"]
        if lk["total"] >= 10 and (lk["empty"] + lk["javascript"]) / lk["total"] > 0.6:
            sig.add("technical", "low", "Mostly dead links", f"{lk['empty'] + lk['javascript']} of {lk['total']} links go nowhere. Cloned phishing pages often look like this.")
        if lk["total"] >= 8 and lk["external"] / max(1, lk["total"]) > 0.8 and claims:
            sig.add("technical", "low", "Links mostly point elsewhere", "Most links lead to other websites, often the real brand's, to look convincing.")

    # ----- AI assessment
    ai: AiAssessment | None = None
    ai_error: str | None = None
    if page is not None and page["wordCount"] >= 5:
        t = time.perf_counter()
        page_text = page["text"][:14000]
        if gateway is not None:
            try:
                page_text = (await asyncio.to_thread(gateway.redact, page_text)).redacted_text
            except Exception as e:
                log.info("redaction skipped for site text: %s", type(e).__name__)
        facts_lines = [
            f"Requested URL: {facts.normalized}", f"Final URL after redirects: {fetch.final_url if fetch else '-'}",
            f"Registrable domain: {final_facts.registrable_domain} (official reviewed brand domain: {'yes' if official else 'no'})",
            f"Page title: {page['title']}", f"Meta description: {page['description'][:200]}",
            f"Domain age (days): {rdap.get('ageDays', 'unknown')}", f"Registrar: {rdap.get('registrar') or 'unknown'}",
            f"TLS: {'valid' if (fetch and fetch.tls or {}).get('valid') else 'invalid or none'}",
            f"Threat intelligence verdict: {rep_verdict}",
            f"Form field types on page: {', '.join(f'{k}×{v}' for k, v in page['fieldKinds'].items()) or 'none'}",
            f"Forms submitting to another domain: {sum(1 for f in page['forms'] if f['actionExternal'])}",
            f"Organisations named on page: {', '.join(c['organization'] for c in claims) or 'none from reference list'}",
            f"Keyword indicators: {', '.join(h['indicator'] for h in page['keywordHits'][:8]) or 'none'}",
            f"Redirect hops: {len(redirect_chain)}",
        ]
        ai, ai_error = await ai_assess(gemini, "\n".join(facts_lines), page_text, timeout=ai_timeout)
        if ai is not None and official:
            ai.impersonatedBrand = None  # a brand cannot be imitated on its own official domain
        timings["aiMs"] = int((time.perf_counter() - t) * 1000)
        if ai is not None:
            sev_map = {"dangerous": "high", "suspicious": "medium", "caution": "low", "likely_safe": "info", "insufficient_evidence": "info"}
            sig.add("ai", sev_map[ai.verdict], f"AI view: {ai.verdict.replace('_', ' ')}", ai.summary[:300], positive=ai.verdict == "likely_safe")
        else:
            limitations.append(f"AI analysis was unavailable ({ai_error}); the result uses deterministic checks only.")
    elif page is not None:
        limitations.append("AI analysis was skipped because the page has no readable text.")

    # ----- combine
    cats = {}
    for c in CATEGORY_LABELS:
        if c == "ai":
            if ai is None:
                cats[c] = None
            else:
                base = {"dangerous": 90, "suspicious": 65, "caution": 40, "likely_safe": 8, "insufficient_evidence": 30}[ai.verdict]
                cats[c] = int(round(30 + (base - 30) * ai.confidence))
        elif c == "reputation" and not rep_available:
            cats[c] = None
        elif c in ("content", "forms", "technical") and page is None:
            cats[c] = None if not any(s["category"] == c for s in sig.items) else sig.score(c)
        else:
            cats[c] = sig.score(c)

    det = [v for k, v in cats.items() if k != "ai" and v is not None]
    det_max = max(det) if det else 0
    det_mean = sum(det) / len(det) if det else 0
    risk = 0.75 * det_max + 0.25 * det_mean
    if cats["ai"] is not None:
        risk += max(-15.0, min(20.0, (cats["ai"] - risk) * 0.35))
        if risk >= 80 and det_max < 80:
            risk = 79.0  # AI alone never makes a site "dangerous"
    if rep_verdict == "VERIFIED_MALICIOUS" or any(i.get("verdict") == "VERIFIED_MALICIOUS" for i in indicators):
        risk = max(risk, 95.0)
    risk_i = int(round(min(100, max(0, risk))))

    evidence_sources = sum([rep_available, page is not None, rdap.get("status") == "ok", ai is not None])
    verdict = _verdict(risk_i)
    if verdict == "likely_safe" and (page is None or not rep_available):
        verdict = "unknown"  # never call it safe without the content and threat checks
    if verdict == "likely_safe" and evidence_sources < 3:
        verdict = "caution"
        limitations.append("Several checks were unavailable, so NOXIS will not call this site safe.")

    sev_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    sig.items.sort(key=lambda s: (s.get("positive", False), sev_order[s["severity"]]))

    return {
        "url": facts.normalized,
        "finalUrl": fetch.final_url if fetch and fetch.final_url else None,
        "domain": final_facts.registrable_domain,
        "hostUnicode": final_facts.host_unicode,
        "verdict": verdict,
        "verdictText": VERDICT_TEXT[verdict],
        "riskScore": risk_i,
        "safetyScore": 100 - risk_i if verdict != "unknown" else None,
        "categories": [{"id": c, "label": CATEGORY_LABELS[c], "risk": v,
                        "signals": sum(1 for s in sig.items if s["category"] == c and not s.get("positive") and s["severity"] != "info")}
                       for c, v in cats.items()],
        "signals": sig.items,
        "ai": ({**ai.model_dump(), "status": "ok"} if ai else {"status": "unavailable", "reason": ai_error or "not_run"}),
        "reputation": {"verdict": rep_verdict, "status": rep.get("status"), "sources": sources,
                       "feedMatches": [{"target": i.get("target"), "verdict": i.get("verdict"), "synthetic": i.get("synthetic", False)} for i in indicators]},
        "connection": {**fetch_info, "tls": (fetch.tls if fetch else None), "redirects": redirect_chain},
        "domainInfo": {"registrable": final_facts.registrable_domain, "official": official, "isIp": final_facts.is_ip,
                       "punycode": final_facts.is_punycode, "rdap": rdap,
                       **({"originDomain": facts.registrable_domain, "originRdap": origin_rdap} if cross_domain else {})},
        "page": ({k: page[k] for k in ("title", "description", "siteName", "generator", "wordCount", "links", "forms", "fieldKinds",
                                       "scripts", "iframes", "obfuscation", "metaRefresh", "images")}
                 | {"keywordHits": [{k: h[k] for k in ("indicator", "group", "count", "terms", "excerpt", "severity")} for h in page["keywordHits"][:12]],
                    "brandsMentioned": [c["organization"] for c in claims],
                    "textPreview": page["text"][:600]} if page else None),
        "limitations": limitations,
        "evidenceCoverage": {"reputation": rep_available, "content": page is not None, "registration": rdap.get("status") == "ok", "ai": ai is not None},
        "timings": {**timings, "totalMs": int((time.perf_counter() - t0) * 1000)},
        "checkedAt": int(time.time() * 1000),
        "disclaimer": "Automated assessment from public signals. Weights are engineering defaults, not validated probabilities.",
    }


# ---------------------------------------------------------------- shared cache (extension deep scan + investigations)

_CACHE_TTL = 600.0
_CACHE: dict[tuple[str, bool], tuple[float, dict]] = {}
_INFLIGHT: dict[tuple[str, bool], asyncio.Task] = {}


async def inspect_site_cached(raw_url: str, *, fresh: bool = False, **kwargs) -> tuple[dict, bool]:
    """inspect_site with a 10-minute per-URL cache and in-flight de-duplication.

    The same URL checked from the extension and then investigated on the web fetches the page and calls
    Gemini once. Results without AI are cached separately from results with AI.
    """
    key = (analyze_url(raw_url).normalized, kwargs.get("gemini") is not None)
    now = time.time()
    hit = _CACHE.get(key)
    if hit and not fresh and now - hit[0] < _CACHE_TTL:
        return hit[1], True
    task = _INFLIGHT.get(key)
    if task is None:
        task = asyncio.create_task(inspect_site(raw_url, **kwargs))
        _INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _INFLIGHT.pop(k, None))
    report = await asyncio.shield(task)
    if len(_CACHE) > 500:
        for k in sorted(_CACHE, key=lambda k: _CACHE[k][0])[:100]:
            _CACHE.pop(k, None)
    _CACHE[key] = (time.time(), report)
    return report, False
