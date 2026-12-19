"""Evidence model shared by agents, the risk engine and the report."""
from __future__ import annotations

import hashlib
import time
from typing import Any, Literal

from pydantic import BaseModel, Field

EvidenceGroup = Literal[
    "url_reputation", "identity", "site_content", "social_engineering", "financial", "scam_patterns", "privacy", "informational"
]
Verification = Literal["observed", "verified", "unknown"]
Origin = Literal["deterministic", "ai", "provider", "retrieval"]
AgentState = Literal["success", "unknown", "error"]


def now_ms() -> int:
    return int(time.time() * 1000)


class Finding(BaseModel):
    findingId: str
    agent: str
    indicatorType: str
    evidenceGroup: EvidenceGroup
    severity: float = Field(ge=0, le=1)
    excerpt: str | None = None
    sourceRef: str | None = None
    observedAt: int = Field(default_factory=now_ms)
    verification: Verification = "observed"
    independenceGroup: str
    origin: Origin
    explanation: str

    @staticmethod
    def make_id(agent: str, indicator: str, excerpt: str | None) -> str:
        h = hashlib.sha256(f"{agent}|{indicator}|{excerpt or ''}".encode()).hexdigest()[:12]
        return f"f_{h}"


class AgentResult(BaseModel):
    agent: str
    state: AgentState
    findings: list[Finding] = Field(default_factory=list)
    data: dict[str, Any] = Field(default_factory=dict)
    # Per evidence group: fraction of that group this agent actually evaluated (0..1).
    coverage: dict[str, float] = Field(default_factory=dict)
    error: str | None = None
    durationMs: int = 0
    usedAi: bool = False
