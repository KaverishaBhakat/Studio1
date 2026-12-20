"""The FRAUDX LangGraph investigation workflow.

START -> validate_input -> privacy_gateway -> extraction -> [router: parallel agents]
      -> aggregate -> risk -> synthesis -> critic -(repair once)-> synthesis
                                                   -> finalize -> persist -> END
"""
from __future__ import annotations

import time

from langgraph.graph import END, START, StateGraph

from app.agents.base import run_agent
from app.agents.critic import critic_agent
from app.agents.domain_identity import domain_identity_agent
from app.agents.extraction import extraction_agent
from app.agents.financial import financial_agent
from app.agents.privacy import privacy_agent
from app.agents.reputation import reputation_agent
from app.agents.retrieval import retrieval_agent
from app.agents.site_inspection import site_inspection_agent
from app.agents.social_engineering import social_engineering_agent
from app.agents.synthesis import deterministic_category, synthesis_agent, template_summary
from app.graph.routing import applicable_groups, plan_route
from app.graph.state import InvestigationState, deps_of
from app.models.findings import AgentResult
from app.services import incident_response, risk_engine
from app.services.language import guidance_language
from app.services.url_analysis import is_official

MAX_TEXT = 20_000
AGENTS = {
    "social_engineering": social_engineering_agent,
    "financial": financial_agent,
    "domain_identity": domain_identity_agent,
    "reputation": reputation_agent,
    "site_inspection": site_inspection_agent,
    "privacy_guardian": privacy_agent,
    "retrieval": retrieval_agent,
}


class InvalidInput(ValueError):
    pass


async def validate_input(state: InvestigationState, config) -> dict:
    deps = deps_of(config)
    text = state.get("text", "") or ""
    if len(text) > MAX_TEXT:
        raise InvalidInput("text_too_long")
    if not text.strip() and state.get("image_png") is None and not (state.get("qr") or {}).get("payloads"):
        raise InvalidInput("empty_input")
    await deps.emit("_STATUS", {"status": "extracting"})
    await deps.emit("INPUT_VALIDATED", {"inputType": state.get("input_type"), "chars": len(text), "hasImage": state.get("image_png") is not None})
    return {"synthesis_attempts": 0}


async def privacy_gateway(state: InvestigationState, config) -> dict:
    """Input was redacted at intake; re-check before any external call (defence in depth)."""
    deps = deps_of(config)
    res = deps.gateway.redact(state.get("text", ""))
    privacy = dict(state.get("privacy") or {"detectedTypes": [], "redactedCount": 0, "limitations": []})
    if res.redacted_count:
        privacy["detectedTypes"] = sorted(set(privacy.get("detectedTypes", [])) | set(res.detected_types))
        privacy["redactedCount"] = privacy.get("redactedCount", 0) + res.redacted_count
    await deps.emit("PRIVACY_REDACTION_COMPLETED", {"detectedTypes": privacy["detectedTypes"], "redactedCount": privacy["redactedCount"], "engine": res.engine})
    return {"text": res.redacted_text, "privacy": privacy}


async def extraction(state: InvestigationState, config) -> dict:
    deps = deps_of(config)
    out = await extraction_agent(state, deps)
    lang = dict(out["language"])
    lang["guidance"] = guidance_language(lang.get("language"), state.get("language", {}).get("preferred"))
    out["language"] = lang
    return out


async def router(state: InvestigationState, config) -> dict:
    deps = deps_of(config)
    route = plan_route(state)
    await deps.emit("_STATUS", {"status": "investigating"})
    return {"route": route}


def _fan_out(state: InvestigationState) -> list[str]:
    return state["route"]


def _agent_node(name: str):
    async def node(state: InvestigationState, config) -> dict:
        return await run_agent(name, AGENTS[name], state, deps_of(config))
    node.__name__ = name
    return node


async def aggregate(state: InvestigationState, config) -> dict:
    findings = [f for r in state.get("agent_results", []) for f in r.findings]
    return {"findings": risk_engine.dedupe_findings(findings)}


async def risk(state: InvestigationState, config) -> dict:
    deps = deps_of(config)
    s = deps.settings
    result = risk_engine.calculate(
        risk_engine.RiskInput(state["findings"], state.get("agent_results", []), applicable_groups(state, state.get("route", []))),
        s.risk_policy_version, s.min_evidence_coverage,
    )
    await deps.emit("_STATUS", {"status": "synthesizing"})
    await deps.emit("RISK_CALCULATED", {"band": result["band"], "score": result["score"], "coverage": result["coverage"], "policyVersion": result["policyVersion"]})
    return {"risk": result}


async def synthesis(state: InvestigationState, config) -> dict:
    return await synthesis_agent(state, deps_of(config))


async def critic(state: InvestigationState, config) -> dict:
    return critic_agent(state, deps_of(config))


def _after_critic(state: InvestigationState) -> str:
    if state["critic"]["passed"] or state.get("synthesis") is None or state.get("synthesis_attempts", 0) >= 2:
        return "finalize"
    return "synthesis"


def _result(state: InvestigationState, name: str) -> AgentResult | None:
    return next((r for r in state.get("agent_results", []) if r.agent == name), None)


async def finalize(state: InvestigationState, config) -> dict:
    deps = deps_of(config)
    findings = state["findings"]
    risk_ = state["risk"]
    lang = state.get("language", {})
    glang = lang.get("guidance", "en")
    limitations = list(dict.fromkeys(state.get("limitations", [])))
    crit = state.get("critic", {"passed": True, "issues": []})

    # Drop findings the critic marked ungrounded.
    ungrounded = {i["findingId"] for i in crit.get("issues", []) if i["type"] == "ungrounded_excerpt"}
    published = [f for f in findings if f.findingId not in ungrounded]

    retrieval = _result(state, "retrieval")
    top_cat = retrieval.data.get("topCategory") if retrieval else None
    syn = state.get("synthesis")
    use_ai = bool(syn) and crit.get("passed", False)
    if syn and not use_ai:
        limitations.append("The AI-written explanation failed validation and was replaced by a template summary built from verified findings.")
    category = (syn.get("category") if use_ai else None) or deterministic_category(published, top_cat)
    classification = {
        "category": category,
        "summary": syn["summary"] if use_ai else template_summary(published, risk_, glang),
        "explanation": syn["explanation"] if use_ai else None,
        "summarySource": "ai_validated" if use_ai else "template",
        "language": glang,
    }

    rep = _result(state, "reputation")
    ident = _result(state, "domain_identity")
    priv = _result(state, "privacy_guardian")
    reputation = {"verdict": rep.data.get("verdict", "UNKNOWN") if rep else "UNKNOWN",
                  "sources": [{k: s.get(k) for k in ("provider", "verdict", "status", "observedAt", "expiresAt", "attribution", "displayNotice", "url")}
                              for s in (rep.data.get("sources", []) if rep else [])],
                  "providerStatus": rep.data.get("providerStatus", []) if rep else ["not_applicable"]}
    reviewed = next((f for f in published if f.indicatorType == "reviewed_threat_indicator"), None)
    enforcement = risk_engine.enforcement(reputation["verdict"], {"verdict": "VERIFIED_MALICIOUS" if reviewed and reviewed.severity >= 1 else "SUSPICIOUS", "indicatorId": reviewed.sourceRef} if reviewed else None, risk_["band"])

    identity = ident.data.get("identity", {}) if ident else {"status": "INSUFFICIENT_EVIDENCE"}
    identity_out = {k: identity.get(k) for k in ("status", "claimedOrganizations", "senderDomains", "linkedDomains", "checks", "note")}
    identity_out["status"] = identity_out["status"] or "INSUFFICIENT_EVIDENCE"
    identity_out["evidenceIds"] = [f.findingId for f in published if f.evidenceGroup == "identity"]

    privacy = state.get("privacy", {})
    finding_dicts = [f.model_dump() for f in published]
    scenarios = incident_response.infer_scenarios(finding_dicts, privacy.get("detectedTypes", []))
    plan = incident_response.build_plan(scenarios, glang, finding_dicts)
    actions = [a["text"] for a in plan["immediateActions"] + plan["recoveryChecklist"]]

    agents = [{"agent": r.agent, "state": r.state, "usedAi": r.usedAi, "durationMs": r.durationMs, "error": r.error} for r in state.get("agent_results", [])]
    for r in state.get("agent_results", []):
        if r.state == "error":
            limitations.append(f"The {r.agent.replace('_', ' ')} agent was unavailable ({r.error}).")
        elif r.error and r.error.startswith("ai_unavailable"):
            # The agent ran on deterministic rules because Gemini failed (e.g. quota). Say so.
            reason = r.error.split(":", 1)[1] if ":" in r.error else "unknown"
            limitations.append(f"AI analysis was unavailable in the {r.agent.replace('_', ' ')} agent ({reason}); its findings come from deterministic rules only.")
    site = _result(state, "site_inspection")
    site_report = site.data.get("report") if site else None
    if site_report:
        for lim in site_report.get("limitations", []):
            limitations.append(f"Site inspection: {lim}")
    elif site and site.state == "error":
        pass  # reported by the generic agent-error limitation above
    if rep and rep.data.get("providerStatus") and "ok" not in rep.data["providerStatus"]:
        limitations.append("No external reputation verdict was available; the URL was assessed from its structure only. A missing listing never means a site is safe.")
    if not deps.gemini.enabled:
        limitations.append("Gemini is not configured: findings come from deterministic analysis only.")
    elif not state.get("consent", {}).get("externalAi"):
        limitations.append("You did not consent to external AI processing: findings come from deterministic analysis only.")
    limitations.append("Risk scores are an evidence-weighted index under policy " + risk_["policyVersion"] + ", not a probability of fraud.")

    degraded = (
        any(r.state == "error" for r in state.get("agent_results", []))
        or (rep is not None and "ok" not in rep.data.get("providerStatus", ["ok"]))
        or not deps.gemini.enabled
        or (state.get("consent", {}).get("externalAi") and not any(r.usedAi for r in state.get("agent_results", [])))
        or (syn is not None and not use_ai)
    )
    status = "partial" if degraded else "completed"

    report = {
        "scanId": state.get("scan_id"),
        "status": status,
        "language": lang.get("language", "und"),
        "risk": {k: risk_[k] for k in ("score", "band", "coverage", "policyVersion", "contributions", "rulesApplied", "disclaimer")},
        "enforcement": enforcement,
        "classification": classification,
        "findings": [{**fd, "evidenceIds": [fd["findingId"]]} for fd in finding_dicts],
        "identity": identity_out,
        "privacy": {"detectedTypes": privacy.get("detectedTypes", []), "redactedCount": privacy.get("redactedCount", 0),
                    "exposureLevel": priv.data.get("exposureLevel", "none") if priv else "unknown"},
        "reputation": reputation,
        "siteInspection": site_report,
        "relatedPatterns": [{k: m.get(k) for k in ("patternId", "patternKey", "title", "category", "language", "similarity", "matchType", "verified", "synthetic", "source")}
                            for m in (retrieval.data.get("relatedPatterns", []) if retrieval else [])],
        "relatedCampaigns": [],
        "extraction": state.get("extraction", {}),
        "conflicts": risk_["conflicts"],
        "agents": agents,
        "critic": {"passed": crit.get("passed", True), "issues": [{k: i[k] for k in ("type", "detail")} for i in crit.get("issues", [])]},
        "recommendedActions": actions,
        "incidentResponse": plan,
        "limitations": limitations,
        "generatedAt": int(time.time() * 1000),
    }
    await deps.emit("REPORT_VALIDATED", {"criticPassed": crit.get("passed", True), "summarySource": classification["summarySource"], "status": status})
    return {"report": report, "status": status}


async def persist(state: InvestigationState, config) -> dict:
    deps = deps_of(config)
    if not deps.persist or deps.convex is None:
        return {}
    report = state["report"]
    published_ids = {f["findingId"] for f in report["findings"]}
    fin = _result(state, "financial")
    try:
        await deps.convex.call("campaigns.recordScan", {
            "scanId": state["scan_id"],
            # Official domains are shared by every genuine message from that organisation, so they
            # are never a campaign-linking signal (would link unrelated legitimate reports).
            "domains": [d for d in state.get("extraction", {}).get("facts", {}).get("publicDomains", []) if not is_official(d)],
            "patternMatches": [{"patternKey": m["patternKey"], "title": m["title"], "matchType": m["matchType"], "similarity": m.get("similarity")}
                               for m in report["relatedPatterns"]],
            "financialSignals": fin.data.get("financialSignals", []) if fin else [],
            "category": report["classification"]["category"],
            "evidenceIds": sorted(published_ids)[:20],
            "similarityThreshold": deps.settings.campaign_similarity_threshold,
        }, retries=1)
        related = await deps.convex.call("campaigns.forScan", {"scanId": state["scan_id"]}, retries=1)
        report["relatedCampaigns"] = related.get("campaigns", [])
        report["candidateLinks"] = len(related.get("candidateLinks", []))
    except Exception:
        report["limitations"].append("Campaign matching was unavailable for this investigation.")
    facts = state.get("extraction", {}).get("facts", {})
    orgs = facts.get("claimedOrganizations") or []
    await deps.convex.event("scans.complete", {
        "scanId": state["scan_id"],
        "attempt": state["attempt"],
        "status": state["status"],
        "findings": [{k: v for k, v in f.model_dump().items() if v is not None} for f in state["findings"] if f.findingId in published_ids],
        "report": report,
        "riskScore": report["risk"]["score"],
        "riskBand": report["risk"]["band"],
        "coverage": report["risk"]["coverage"],
        **({"claimedOrganization": orgs[0]["organization"]} if orgs else {}),
        **({"senderDomain": facts["senderDomains"][0]} if facts.get("senderDomains") else {}),
    })
    if deps.geniffy is not None and state.get("owner_id") and state.get("text"):
        await deps.geniffy.remember_user_message(
            state["owner_id"],
            state["text"],
            title=f"Scan {state['scan_id']}",
        )
    return {}


def build_graph():
    g = StateGraph(InvestigationState)
    g.add_node("validate_input", validate_input)
    g.add_node("privacy_gateway", privacy_gateway)
    g.add_node("extraction", extraction)
    g.add_node("router", router)
    for name in AGENTS:
        g.add_node(name, _agent_node(name))
    g.add_node("aggregate", aggregate)
    g.add_node("risk", risk)
    g.add_node("synthesis", synthesis)
    g.add_node("critic", critic)
    g.add_node("finalize", finalize)
    g.add_node("persist", persist)

    g.add_edge(START, "validate_input")
    g.add_edge("validate_input", "privacy_gateway")
    g.add_edge("privacy_gateway", "extraction")
    g.add_edge("extraction", "router")
    g.add_conditional_edges("router", _fan_out, list(AGENTS))
    for name in AGENTS:
        g.add_edge(name, "aggregate")
    g.add_edge("aggregate", "risk")
    g.add_edge("risk", "synthesis")
    g.add_edge("synthesis", "critic")
    g.add_conditional_edges("critic", _after_critic, ["synthesis", "finalize"])
    g.add_edge("finalize", "persist")
    g.add_edge("persist", END)
    return g.compile()


GRAPH = build_graph()
