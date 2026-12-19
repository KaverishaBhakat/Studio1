"""Agent 2 - Social engineering: urgency, threats, impersonation, rewards, secrecy, credential harvesting."""
from __future__ import annotations

from app.agents.base import ai_allowed
from app.agents.lexical import GeminiUnavailable, ai_findings, lexicon_findings, tactic_model
from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult
from app.services.lexicon import SOCIAL_RULES

TACTICS = ("artificial_urgency", "threat_or_penalty", "emotional_manipulation", "impersonation", "fake_reward",
           "secrecy_request", "credential_request", "authority_claim", "remote_access_request")
INDEPENDENCE = {"artificial_urgency": "se_urgency", "threat_or_penalty": "se_threat", "emotional_manipulation": "se_emotion",
                "impersonation": "se_authority", "authority_claim": "se_authority", "fake_reward": "se_reward",
                "secrecy_request": "se_secrecy", "credential_request": "se_credentials", "remote_access_request": "se_remote"}
SCHEMA = tactic_model(TACTICS, "SocialEngineering")
TASK = ("Identify social-engineering tactics in the message. Only list a tactic if an exact excerpt shows it. "
        "Ordinary polite urgency in legitimate notices (e.g. a real appointment reminder) should get low confidence.")


async def social_engineering_agent(state: InvestigationState, deps: Deps) -> AgentResult:
    text = state.get("text", "")
    findings = lexicon_findings("social_engineering", text, SOCIAL_RULES)
    coverage, used_ai, err = 0.6, False, None
    if ai_allowed(state, deps):
        try:
            ai, dropped = await ai_findings(deps.gemini, "social_engineering", "social_engineering", TASK, SCHEMA, text, INDEPENDENCE)
            findings += ai
            coverage, used_ai = 1.0, True
            if dropped:
                err = f"{dropped} ungrounded AI finding(s) discarded"
        except GeminiUnavailable as e:
            err = f"ai_unavailable:{e}"
    return AgentResult(agent="social_engineering", state="success", findings=findings,
                       coverage={"social_engineering": coverage}, usedAi=used_ai, error=err)
