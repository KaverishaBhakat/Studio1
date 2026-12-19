"""Site inspection agent: fetches the submitted link on the server and analyses the live page.

Runs only inside an investigation the user started. Uses the SSRF-safe fetcher (services/safe_fetch.py)
and the site inspector; nothing on the page is executed. Gemini is used only with the user's
external-AI consent.

Findings go to the `site_content` evidence group. Reputation and URL-structure signals are left to the
reputation and domain-identity agents so the same evidence is not counted twice.
"""
from __future__ import annotations

from app.agents.base import ai_allowed
from app.agents.reputation import lookup_indicators
from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult, Finding
from app.services.site_inspector import inspect_site_cached
from app.services.url_analysis import UrlRejected

SEVERITY = {"critical": 0.9, "high": 0.7, "medium": 0.45, "low": 0.2}
# Inspector signal categories counted here; each is one independence group (correlated within, independent across).
COUNTED = {"connection", "content", "forms", "technical"}
DOMAIN_AGE_TITLES = ("Brand-new domain", "Recently registered domain", "Domain under a year old", "Short registration")
AI_SEVERITY = {"dangerous": 0.6, "suspicious": 0.4, "caution": 0.2}

REPORT_KEYS = ("url", "finalUrl", "domain", "hostUnicode", "verdict", "verdictText", "riskScore", "safetyScore", "categories",
               "signals", "ai", "connection", "domainInfo", "page", "limitations", "evidenceCoverage", "timings", "checkedAt", "disclaimer")


def _pick_url(state: InvestigationState) -> str | None:
    for u in state.get("extraction", {}).get("facts", {}).get("urls", []):
        if u.get("normalized"):
            return u["normalized"]
    return None


async def site_inspection_agent(state: InvestigationState, deps: Deps) -> AgentResult:
    url = _pick_url(state)
    if not url:
        return AgentResult(agent="site_inspection", state="unknown", error="no_urls")
    use_ai = ai_allowed(state, deps)
    try:
        rep, _cached = await inspect_site_cached(url, reputation=deps.reputation, convex=deps.convex, gemini=deps.gemini if use_ai else None,
                                 gateway=deps.gateway, lookup_indicators=lookup_indicators,
                                 # leave room inside the per-agent limit: fetch ≤14 s overlaps reputation; AI gets the rest
                                 ai_timeout=max(5.0, deps.settings.agent_timeout_seconds - 16))
    except UrlRejected as e:
        return AgentResult(agent="site_inspection", state="unknown", error=f"url_rejected:{e.code}")

    findings: list[Finding] = []
    for s in rep["signals"]:
        if s.get("positive") or s["severity"] == "info":
            continue
        cat = s["category"]
        if cat == "domain" and not s["title"].startswith(DOMAIN_AGE_TITLES):
            continue  # URL-structure indicators belong to the domain-identity agent
        if cat not in COUNTED and cat != "domain":
            continue
        quote = f' Page text: "{s["evidence"][:200]}".' if s.get("evidence") else ""
        findings.append(Finding(
            findingId=Finding.make_id("site_inspection", s["title"], rep["domain"] + "|" + s["detail"][:80]),
            agent="site_inspection", indicatorType="site_" + s["title"].lower().replace(" ", "_")[:60], evidenceGroup="site_content",
            severity=SEVERITY[s["severity"]], excerpt=None, independenceGroup=f"site_{'domain_age' if cat == 'domain' else cat}",
            origin="deterministic", verification="observed", sourceRef=f"site:{rep['domain']}",
            explanation=f"{s['title']}: {s['detail']}{quote}",
        ))

    ai = rep.get("ai", {})
    if ai.get("status") == "ok" and ai.get("verdict") in AI_SEVERITY:
        findings.append(Finding(
            findingId=Finding.make_id("site_inspection", "ai_assessment", rep["domain"]),
            agent="site_inspection", indicatorType=f"site_ai_{ai['verdict']}", evidenceGroup="site_content",
            severity=round(AI_SEVERITY[ai["verdict"]] * float(ai.get("confidence") or 0), 2), excerpt=None,
            independenceGroup="site_ai", origin="ai", verification="observed", sourceRef=f"site:{rep['domain']}",
            explanation=f"AI review of the page ({ai['verdict'].replace('_', ' ')}): {ai.get('summary', '')[:400]}",
        ))

    fetched = rep["evidenceCoverage"]["content"]
    coverage = 1.0 if fetched else (0.4 if rep["connection"].get("status") in ("failed", "blocked", "not_fetched") else 0.0)
    await deps.emit("SITE_INSPECTED", {"domain": rep["domain"], "verdict": rep["verdict"], "safetyScore": rep["safetyScore"],
                                       "fetched": fetched, "aiUsed": ai.get("status") == "ok"})
    return AgentResult(
        agent="site_inspection", state="success", findings=findings, usedAi=ai.get("status") == "ok",
        coverage={"site_content": coverage},
        data={"report": {k: rep.get(k) for k in REPORT_KEYS}},
        error=None if fetched else f"page_not_analysed:{rep['connection'].get('status')}",
    )
