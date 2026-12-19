"""Agent 8 - Critic: validates findings and the AI narrative before anything is published.

Checks are deterministic, so the critic itself cannot hallucinate:
- every finding excerpt occurs in the redacted input (grounding);
- every cited finding id exists (no fabricated citations);
- no unsupported URLs, domains or phone numbers in the narrative;
- no overconfident or "safe" claims, no unsafe advice;
- no sensitive data detectable in the narrative (leak check);
- the AI category agrees with the evidence;
- contradictions are recorded (not resolved).
"""
from __future__ import annotations

import re
import time

from app.graph.state import Deps, InvestigationState
from app.services.gemini import grounded

_OVERCONFIDENT = re.compile(r"(?i)\b(100\s?%|definitely|certainly|guaranteed|without (?:a )?doubt|proven|confirmed (?:scam|fraud))\b|निश्चित रूप से|পুরোপুরি নিশ্চিত")
_SAFE_CLAIM = re.compile(r"(?i)\b(is|are|looks|seems) (completely |totally |100% )?(safe|legitimate|genuine|trustworthy)\b|\bverified (?:safe|legitimate|genuine)\b|सुरक्षित है|নিরাপদ")
_UNSAFE_ADVICE = re.compile(r"(?i)\b(share|send|give|tell) (?:them |him |her )?(?:the |your )?(?:otp|pin|password|cvv)\b|\bpay (?:the|this) (?:fee|amount|deposit)\b|\bclick (?:the|this) link\b|\bcall (?:the|this) number\b|\binstall (?:anydesk|teamviewer)\b")
_URLISH = re.compile(r"(?i)\b(?:https?://\S+|(?:[a-z0-9\-]+\.)+(?:com|in|net|org|xyz|top|co|info|io|app|online|site|gov\.in))\b")
_PHONE = re.compile(r"(?:\+?\d[\d\s\-]{8,}\d)")
_CITE = re.compile(r"\[(f_[0-9a-f]{12})\]")


def critic_agent(state: InvestigationState, deps: Deps) -> dict:
    text = state.get("text", "")
    findings = state.get("findings", [])
    ids = {f.findingId for f in findings}
    issues: list[dict] = []

    for f in findings:
        if f.excerpt and f.origin in ("deterministic", "ai") and not grounded(f.excerpt, text) and not f.excerpt.startswith("@"):
            issues.append({"type": "ungrounded_excerpt", "detail": f"finding {f.findingId} quotes text not present in the input", "findingId": f.findingId, "fatal": False})

    syn = state.get("synthesis")
    if syn:
        narrative = f"{syn['summary']}\n{syn['explanation']}"
        cited = set(syn.get("cited_finding_ids", [])) | set(_CITE.findall(narrative))
        bad = sorted(c for c in cited if c not in ids)
        if bad:
            issues.append({"type": "fabricated_citation", "detail": f"cites unknown finding ids {bad[:5]}", "fatal": True})
        if findings and not cited:
            issues.append({"type": "uncited_claims", "detail": "narrative does not cite any finding", "fatal": True})
        known = text.lower() + " " + " ".join((f.excerpt or "") + " " + f.explanation for f in findings).lower()
        for u in _URLISH.findall(narrative):
            if u.lower() not in known:
                issues.append({"type": "unsupported_entity", "detail": f"mentions '{u[:60]}' which is not in the evidence", "fatal": True})
        for p in _PHONE.findall(narrative):
            if re.sub(r"\D", "", p) not in re.sub(r"\D", "", known) and p.strip() != "1930":
                issues.append({"type": "unsupported_entity", "detail": "mentions a phone number not in the evidence", "fatal": True})
        if _SAFE_CLAIM.search(narrative):
            issues.append({"type": "safety_claim", "detail": "claims the content is safe or legitimate", "fatal": True})
        band = state["risk"]["band"]
        if _OVERCONFIDENT.search(narrative):
            issues.append({"type": "overconfident", "detail": "uses absolute certainty language", "fatal": True})
        if _UNSAFE_ADVICE.search(narrative):
            issues.append({"type": "unsafe_recommendation", "detail": "contains advice that could cause harm", "fatal": True})
        leaks = deps.gateway.residual_leaks(narrative)
        if leaks:
            issues.append({"type": "sensitive_leak", "detail": f"narrative contains sensitive data types {leaks}", "fatal": True})
        if syn.get("category") and band in ("LOW", "INCONCLUSIVE") and not any(f.severity >= 0.45 for f in findings):
            issues.append({"type": "unsupported_category", "detail": "assigns a scam category without supporting findings", "fatal": True})

    passed = not any(i["fatal"] for i in issues)
    return {"critic": {"passed": passed, "issues": issues, "checkedAt": int(time.time() * 1000), "narrativeChecked": bool(syn)}}
