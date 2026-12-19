"""Agent 4 - Domain and identity: URL structure, lookalikes, punycode, claimed-organisation consistency."""
from __future__ import annotations

from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult, Finding
from app.services.identity import analyze_identity
from app.services.url_analysis import analyze_url

IDENTITY_INDICATORS = {"lookalike_domain", "brand_in_unofficial_domain", "homoglyph_brand_imitation"}


async def domain_identity_agent(state: InvestigationState, deps: Deps) -> AgentResult:
    text = state.get("text", "")
    facts = state.get("extraction", {}).get("facts", {})
    findings: list[Finding] = []
    for u in facts.get("urls", [])[:10]:
        url = analyze_url(u["normalized"])
        for ind in url.indicators:
            if ind.get("informational") or ind["severity"] <= 0:
                continue
            is_identity = ind["type"] in IDENTITY_INDICATORS
            shown = url.host_unicode if url.host_unicode in text else (url.host if url.host in text else None)
            findings.append(Finding(
                findingId=Finding.make_id("domain_identity", ind["type"], url.registrable_domain),
                agent="domain_identity", indicatorType=ind["type"],
                evidenceGroup="identity" if is_identity else "url_reputation", severity=ind["severity"],
                excerpt=shown, independenceGroup="id_domain_imitation" if is_identity else f"url_structure:{ind['type']}",
                origin="deterministic", verification="observed", sourceRef=f"url_analysis:{url.registrable_domain}",
                explanation=ind["detail"],
            ))
    claims = [i["value"] for i in state.get("extraction", {}).get("interpretations", []) if i["field"] == "claimed_organization"]
    identity = analyze_identity(text, facts.get("publicDomains", []), claims)
    findings += identity.pop("findings")
    cov = 1.0 if identity["status"] != "INSUFFICIENT_EVIDENCE" else 0.5
    return AgentResult(
        agent="domain_identity", state="success" if identity["status"] != "INSUFFICIENT_EVIDENCE" or findings else "unknown",
        findings=findings, coverage={"identity": cov}, data={"identity": identity},
        error=None if identity["status"] != "INSUFFICIENT_EVIDENCE" else "no_authoritative_reference",
    )
