"""URL normalization and deterministic structural analysis.

Nothing here fetches a URL. Analysis is lexical only.
"""
from __future__ import annotations

import ipaddress
import json
import re
import unicodedata
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

import idna
import tldextract

DATASETS = Path(__file__).resolve().parents[3] / "datasets"

# Offline public-suffix list (bundled snapshot): never fetch at runtime.
# bank.in / fin.in: RBI-restricted second-level domains for Indian banks and NBFCs (2025), missing from older
# bundled public-suffix snapshots. Without them every bank collapses to the registrable domain "bank.in".
RESTRICTED_SUFFIXES = ("bank.in", "fin.in")
_extract = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None, extra_suffixes=RESTRICTED_SUFFIXES)

_ALLOWED_SCHEMES = {"http", "https"}
_SENSITIVE_PARAMS = {"token", "access_token", "id_token", "auth", "key", "apikey", "api_key", "otp", "password", "pwd", "pass",
                     "session", "sessionid", "sid", "code", "signature", "sig", "secret", "email", "phone", "mobile"}
_URL_RE = re.compile(r"(?i)\b(?:https?://|www\.)[^\s<>\"'()\[\]{}]+|\b(?:[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.)+(?:xn--[a-z0-9\-]+|[a-z]{2,24})(?:/[^\s<>\"']*)?")
_SUSPICIOUS_TLDS = {"zip", "mov", "xyz", "top", "tk", "ml", "ga", "cf", "gq", "click", "country", "kim", "work", "rest", "cam", "icu", "buzz", "sbs", "cfd"}
_SHORTENERS = {"bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "shorturl.at", "tiny.cc", "s.id", "ow.ly", "rebrand.ly"}
_LURE_WORDS = ("login", "signin", "verify", "update", "secure", "account", "kyc", "bank", "wallet", "payment", "refund", "reward", "bonus", "otp", "unlock", "suspend")
# Small confusables map: characters commonly used to imitate Latin letters.
_CONFUSABLES = str.maketrans({"а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "ⅼ": "l", "ο": "o", "α": "a", "ν": "v", "ı": "i", "0": "o", "1": "l"})
_TEXT_EXT = {"pdf", "txt", "png", "jpg", "jpeg", "gif", "html", "htm", "php", "js", "css", "doc", "docx", "xls", "xlsx"}


class UrlRejected(ValueError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass
class UrlFacts:
    original_redacted: str
    normalized: str
    scheme: str
    host: str
    host_unicode: str
    registrable_domain: str
    suffix: str
    subdomain: str
    is_ip: bool
    is_punycode: bool
    eligible_for_lookup: bool
    ineligible_reason: str | None
    indicators: list[dict] = field(default_factory=list)


@lru_cache
def official_domains() -> dict:
    data = json.loads((DATASETS / "official_domains.json").read_text())
    orgs = data["organizations"]
    alias_to_org = {a.lower(): o for o in orgs for a in o["aliases"]}
    official = {d.lower() for o in orgs for d in o["domains"]}
    brands = {}
    for o in orgs:
        for d in o["domains"]:
            label = _extract(d).domain.lower()
            if len(label) >= 3:
                brands.setdefault(label, o["organization"])
    return {"meta": data["_meta"], "orgs": orgs, "alias_to_org": alias_to_org, "official": official, "brands": brands}


def _levenshtein(a: str, b: str, limit: int = 3) -> int:
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def redact_query(url: str) -> str:
    parts = urlsplit(url)
    if not parts.query:
        return url
    q = [(k, "[REDACTED]" if k.lower() in _SENSITIVE_PARAMS else v) for k, v in parse_qsl(parts.query, keep_blank_values=True)]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(q, safe="[]"), ""))


def extract_urls(text: str, limit: int = 20) -> list[str]:
    out: list[str] = []
    for m in _URL_RE.finditer(text):
        raw = m.group(0).rstrip(".,;:!?)")
        # Skip things like "file.pdf" or redaction placeholders' domains captured as bare words.
        tail = raw.rsplit(".", 1)[-1].lower()
        if "://" not in raw and not raw.lower().startswith("www.") and (tail in _TEXT_EXT or "@" in text[max(0, m.start() - 1):m.start()]):
            continue
        if raw not in out:
            out.append(raw)
        if len(out) >= limit:
            break
    return out


def _host_is_private(host: str) -> bool:
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        return host in {"localhost"} or host.endswith((".localhost", ".local", ".internal", ".lan", ".home.arpa"))
    return not ip.is_global


def analyze_url(raw: str) -> UrlFacts:
    """Normalizes and inspects a URL. Raises UrlRejected for unparseable input."""
    raw = raw.strip()
    if len(raw) > 2048:
        raise UrlRejected("URL_TOO_LONG")
    # "scheme:" without a port number after it is a scheme (javascript:, data:, file:...).
    has_scheme = re.match(r"(?i)^[a-z][a-z0-9+.\-]*:(?!\d)", raw) is not None
    candidate = raw if has_scheme else f"http://{raw}"
    parts = urlsplit(candidate)
    scheme = parts.scheme.lower()
    if scheme not in _ALLOWED_SCHEMES:
        raise UrlRejected("UNSUPPORTED_SCHEME")
    host = (parts.hostname or "").rstrip(".").lower()
    if not host:
        raise UrlRejected("MISSING_HOST")

    indicators: list[dict] = []
    has_credentials = parts.username is not None or parts.password is not None
    is_ip = False
    try:
        ipaddress.ip_address(host.strip("[]"))
        is_ip = True
    except ValueError:
        pass

    host_unicode = host
    is_punycode = False
    if not is_ip:
        try:
            ascii_host = idna.encode(host, uts46=True).decode() if any(ord(c) > 127 for c in host) else host
            host_unicode = idna.decode(ascii_host) if "xn--" in ascii_host else host
        except idna.IDNAError:
            raise UrlRejected("INVALID_HOSTNAME")
        is_punycode = ascii_host != host or "xn--" in ascii_host
        host = ascii_host

    ext = _extract(host)
    registrable = ext.top_domain_under_public_suffix if hasattr(ext, "top_domain_under_public_suffix") else ext.registered_domain
    if not registrable and not is_ip and host.count(".") >= 1:
        # Suffix not on the public suffix list (e.g. reserved .test): treat the last label as the suffix.
        registrable = ".".join(host.split(".")[-2:])
    registrable = (registrable or host).lower()

    try:
        port = parts.port
    except ValueError:
        raise UrlRejected("INVALID_PORT")
    host_net = f"[{host}]" if is_ip and ":" in host else host
    netloc = host_net if port in (None, 80 if scheme == "http" else 443) else f"{host_net}:{port}"
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    normalized = urlunsplit((scheme, netloc, path, parts.query, ""))
    normalized = redact_query(normalized)

    eligible, reason = True, None
    if has_credentials:
        eligible, reason = False, "CREDENTIALS_IN_URL"
        indicators.append({"type": "credentials_in_url", "severity": 0.7, "detail": "URL embeds a username or password (user@host trick)."})
    if _host_is_private(host):
        eligible, reason = False, "PRIVATE_NETWORK_TARGET"
    if is_ip and eligible is not False:
        indicators.append({"type": "ip_address_host", "severity": 0.5, "detail": "URL uses a raw IP address instead of a domain name."})
    if is_punycode:
        skeleton = unicodedata.normalize("NFKC", host_unicode).translate(_CONFUSABLES)
        indicators.append({"type": "punycode_domain", "severity": 0.4, "detail": f"Internationalized domain; displays as '{host_unicode}'."})
        sk_label = _extract(skeleton).domain
        if sk_label in official_domains()["brands"]:
            indicators.append({"type": "homoglyph_brand_imitation", "severity": 0.9,
                               "detail": f"Characters imitate the brand '{official_domains()['brands'][sk_label]}'."})
    if not is_ip:
        indicators.extend(_lookalike(registrable, ext.domain.lower(), ext.subdomain.lower()))
        if ext.suffix.split(".")[-1] in _SUSPICIOUS_TLDS:
            indicators.append({"type": "high_abuse_tld", "severity": 0.25, "detail": f"Top-level domain '.{ext.suffix}' is frequently abused."})
        if registrable in _SHORTENERS:
            indicators.append({"type": "url_shortener", "severity": 0.3, "detail": "Link shortener hides the real destination."})
        if ext.subdomain.count(".") >= 3:
            indicators.append({"type": "deep_subdomain", "severity": 0.3, "detail": "Unusually many subdomain levels."})
        if not ext.domain.startswith("xn--") and ext.domain.count("-") >= 2:
            indicators.append({"type": "hyphenated_domain", "severity": 0.2, "detail": "Domain name made of several hyphenated words."})
    lure = [w for w in _LURE_WORDS if w in (host + path).lower()]
    if lure and registrable not in official_domains()["official"]:
        indicators.append({"type": "lure_keywords_in_url", "severity": 0.25, "detail": f"URL contains lure words: {', '.join(lure[:4])}."})
    if scheme == "http" and not is_ip:
        indicators.append({"type": "no_tls", "severity": 0.1, "detail": "Plain HTTP link."})

    return UrlFacts(
        original_redacted=redact_query(raw if "://" in raw else candidate),
        normalized=normalized,
        scheme=scheme,
        host=host,
        host_unicode=host_unicode,
        registrable_domain=registrable,
        suffix=ext.suffix,
        subdomain=ext.subdomain,
        is_ip=is_ip,
        is_punycode=is_punycode,
        eligible_for_lookup=eligible,
        ineligible_reason=reason,
        indicators=indicators,
    )


def _lookalike(registrable: str, label: str, subdomain: str) -> list[dict]:
    ref = official_domains()
    if registrable in ref["official"]:
        return [{"type": "official_domain", "severity": 0.0, "detail": f"Matches a reviewed official domain ({registrable}).", "informational": True}]
    out = []
    tokens = set(re.split(r"[-.]", label)) | set(re.split(r"[-.]", subdomain))
    for brand, org in ref["brands"].items():
        if brand in tokens or (len(brand) >= 5 and brand in label):
            out.append({"type": "brand_in_unofficial_domain", "severity": 0.6,
                        "detail": f"Uses the name '{brand}' ({org}) on a domain that is not on the reviewed official list."})
            break
        if len(brand) >= 4 and 0 < _levenshtein(label, brand, 2) <= (1 if len(brand) < 6 else 2):
            out.append({"type": "lookalike_domain", "severity": 0.75, "detail": f"Spelled like '{brand}' ({org}) but is a different domain."})
            break
    return out


def is_official(domain: str) -> bool:
    d = domain.lower()
    ref = official_domains()["official"]
    return d in ref or any(d.endswith("." + o) for o in ref)


def lookup_targets(facts: "UrlFacts") -> list[str]:
    """Normalized URL, host and every parent domain down to the registrable domain (or two labels).

    Matches how Chrome DNR `requestDomains` treats subdomains: an indicator for
    `bad.test` also covers `login.bad.test`.
    """
    out = [facts.normalized, facts.host]
    if not facts.is_ip:
        labels = facts.host.split(".")
        floor = max(2, len(facts.registrable_domain.split(".")))
        for i in range(1, len(labels) - floor + 1):
            out.append(".".join(labels[i:]))
        out.append(facts.registrable_domain)
    return list(dict.fromkeys(out))[:10]
