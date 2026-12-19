"""Agent 5 - Privacy Guardian: exposure assessment and leak check of the (already redacted) input."""
from __future__ import annotations

from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult, Finding

HIGH = {"OTP", "PASSWORD", "CARD_NUMBER", "CARD_CVV", "BANK_ACCOUNT", "API_KEY", "ACCESS_TOKEN", "PRIVATE_KEY", "SECRET", "URL_SECRET"}
MEDIUM = {"AADHAAR", "PAN", "UPI_ID", "PHONE", "EMAIL", "PERSON_NAME"}


async def privacy_agent(state: InvestigationState, deps: Deps) -> AgentResult:
    text = state.get("text", "")
    privacy = state.get("privacy", {})
    detected = set(privacy.get("detectedTypes", []))
    # Defence in depth: anything still detectable is redacted now and reported.
    leaks = deps.gateway.residual_leaks(text)
    findings = []
    for t in sorted(detected & HIGH):
        findings.append(Finding(
            findingId=Finding.make_id("privacy_guardian", "sensitive_data_in_input", t),
            agent="privacy_guardian", indicatorType=f"exposed_{t.lower()}", evidenceGroup="privacy", severity=0.0,
            excerpt=f"[{t}_REDACTED]" if f"[{t}_REDACTED]" in text else None, independenceGroup=f"privacy_{t}",
            origin="deterministic", verification="observed", sourceRef="privacy_gateway",
            explanation=f"The submitted content contained a {t.replace('_', ' ').lower()}; it was redacted before analysis. If you shared it with anyone, treat it as compromised.",
        ))
    level = "high" if detected & HIGH else "medium" if detected & MEDIUM else "none"
    return AgentResult(agent="privacy_guardian", state="success", findings=findings,
                       data={"exposureLevel": level, "detectedTypes": sorted(detected), "residualLeaks": leaks,
                             "redactedCount": privacy.get("redactedCount", 0)})
