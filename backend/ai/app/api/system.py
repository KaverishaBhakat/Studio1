from __future__ import annotations

import time

import httpx
from fastapi import APIRouter, Request

from app.config import APP_VERSION, get_settings

router = APIRouter(tags=["system"])


@router.get("/health")
async def health() -> dict:
    """Liveness: the process is up."""
    return {"status": "ok", "time": int(time.time() * 1000)}


@router.get("/ready")
async def ready(request: Request) -> dict:
    """Readiness: dependencies reachable / configured. Never returns secrets."""
    s = get_settings()
    checks = {}
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            r = await c.get(f"{s.convex_url}/.well-known/jwks.json")
            checks["convex"] = "ok" if r.status_code == 200 else f"http_{r.status_code}"
            # JWKS answers even on an empty deployment; confirm our functions are actually deployed.
            q = await c.post(f"{s.convex_url}/api/query", json={"path": "users:me", "args": {}, "format": "json"})
            msg = (q.json().get("errorMessage") or "") if q.status_code < 500 else ""
            checks["convexFunctions"] = "missing" if "Could not find public function" in msg else "deployed"
    except (httpx.HTTPError, ValueError):
        checks.setdefault("convex", "unreachable")
        checks.setdefault("convexFunctions", "unknown")
    checks["gemini"] = "configured" if s.gemini_enabled else "not_configured"
    checks["reputationProvider"] = s.reputation_provider or "not_configured"
    checks["reputationSecondary"] = s.reputation_secondary_provider or "not_configured"
    checks["privacyEngine"] = request.app.state.gateway.engine
    runner = request.app.state.runner
    checks["jobs"] = {"active": runner.active, "maxBacklog": runner.max_backlog}
    ok = checks["convex"] == "ok" and checks.get("convexFunctions") == "deployed"
    return {"status": "ready" if ok else "degraded", "checks": checks}


@router.get("/version")
async def version() -> dict:
    s = get_settings()
    return {"name": s.app_name, "version": APP_VERSION, "riskPolicyVersion": s.risk_policy_version,
            "embedding": f"{s.gemini_embedding_model}:{s.embedding_dimensions}", "environment": s.app_env}
