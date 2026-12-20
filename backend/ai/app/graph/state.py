"""Typed LangGraph state and run-time dependencies."""
from __future__ import annotations

import operator
from dataclasses import dataclass
from typing import Annotated, Any, Awaitable, Callable, TypedDict

from app.config import Settings
from app.models.findings import AgentResult, Finding

Emit = Callable[[str, dict | None], Awaitable[None]]


class InvestigationState(TypedDict, total=False):
    scan_id: str
    owner_id: str
    attempt: int
    input_type: str
    text: str                     # redacted text only
    language: dict
    consent: dict
    privacy: dict
    qr: dict | None
    image_png: bytes | None
    extraction: dict
    route: list[str]
    agent_results: Annotated[list[AgentResult], operator.add]
    findings: list[Finding]
    risk: dict
    synthesis: dict | None
    synthesis_attempts: int
    critic: dict
    report: dict
    status: str
    limitations: Annotated[list[str], operator.add]


@dataclass
class Deps:
    settings: Settings
    gemini: Any          # GeminiService
    reputation: Any      # ReputationService
    convex: Any          # ConvexClient | None (None in offline evaluation)
    gateway: Any         # PrivacyGateway
    emit: Emit
    persist: bool = True
    geniffy: Any = None  # GeniffyMemoryService | None


def deps_of(config) -> Deps:
    return config["configurable"]["deps"]
