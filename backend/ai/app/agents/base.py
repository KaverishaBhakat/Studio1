"""Common agent wrapper: bounded time, explicit execution state, factual events."""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Awaitable, Callable

from app.graph.state import Deps, InvestigationState
from app.models.findings import AgentResult

logger = logging.getLogger("fraudx.agents")

AgentFn = Callable[[InvestigationState, Deps], Awaitable[AgentResult]]


async def run_agent(name: str, fn: AgentFn, state: InvestigationState, deps: Deps) -> dict:
    await deps.emit("AGENT_STARTED", {"agent": name})
    t0 = time.perf_counter()
    try:
        result = await asyncio.wait_for(fn(state, deps), timeout=deps.settings.agent_timeout_seconds)
    except asyncio.TimeoutError:
        result = AgentResult(agent=name, state="error", error="timeout")
    except Exception as e:  # an agent failure must not fail the investigation
        logger.warning("agent %s failed: %s", name, type(e).__name__)
        result = AgentResult(agent=name, state="error", error=type(e).__name__)
    result.durationMs = int((time.perf_counter() - t0) * 1000)
    summary = {"agent": name, "state": result.state, "findings": len(result.findings), "durationMs": result.durationMs, "usedAi": result.usedAi}
    if result.state == "success":
        await deps.emit("AGENT_COMPLETED", summary)
    else:
        await deps.emit("AGENT_UNAVAILABLE", {**summary, "reason": result.error or "insufficient_evidence"})
    return {"agent_results": [result]}


def ai_allowed(state: InvestigationState, deps: Deps) -> bool:
    return bool(deps.gemini.enabled and state.get("consent", {}).get("externalAi"))
