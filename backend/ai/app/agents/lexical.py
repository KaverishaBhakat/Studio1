"""Shared logic for lexicon-plus-AI agents."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.models.findings import Finding
from app.services.gemini import GeminiUnavailable, grounded
from app.services.lexicon import Rule, excerpt_around, match_rules

CONF_SEVERITY = {"low": 0.35, "medium": 0.55, "high": 0.75}


def lexicon_findings(agent: str, text: str, rules: list[Rule]) -> list[Finding]:
    out = []
    for rule, match, start in match_rules(text, rules):
        excerpt = excerpt_around(text, start, match)
        out.append(Finding(
            findingId=Finding.make_id(agent, rule.indicator, match.lower()),
            agent=agent, indicatorType=rule.indicator, evidenceGroup=rule.group, severity=rule.severity,
            excerpt=excerpt, independenceGroup=rule.independence, origin="deterministic", verification="observed",
            sourceRef=f"lexicon:{rule.indicator}", explanation=rule.explanation,
        ))
    return out


def tactic_model(tactics: tuple[str, ...], name: str):
    class AiTactic(BaseModel):
        tactic: Literal[tactics]  # type: ignore[valid-type]
        excerpt: str = Field(max_length=400, description="Exact quote from the input")
        explanation: str = Field(max_length=300)
        confidence: Literal["low", "medium", "high"]

    class AiTactics(BaseModel):
        tactics: list[AiTactic] = Field(default_factory=list, max_length=10)

    AiTactics.__name__ = AiTactics.__qualname__ = f"{name}Tactics"
    return AiTactics


async def ai_findings(gemini, agent: str, group: str, task: str, schema, text: str, independence: dict[str, str]) -> tuple[list[Finding], int]:
    """Returns (grounded findings, number dropped as ungrounded). Raises GeminiUnavailable."""
    res = await gemini.generate_json(task, schema, text)
    out, dropped = [], 0
    for t in res.tactics:
        if not grounded(t.excerpt, text):
            dropped += 1
            continue
        out.append(Finding(
            findingId=Finding.make_id(agent, f"ai:{t.tactic}", t.excerpt.lower()),
            agent=agent, indicatorType=t.tactic, evidenceGroup=group, severity=CONF_SEVERITY[t.confidence],
            excerpt=t.excerpt.strip(), independenceGroup=independence.get(t.tactic, f"ai_{t.tactic}"),
            origin="ai", verification="observed", sourceRef=f"gemini:{agent}",
            explanation=f"AI interpretation: {t.explanation}",
        ))
    return out, dropped


__all__ = ["lexicon_findings", "tactic_model", "ai_findings", "GeminiUnavailable"]
