from __future__ import annotations

import time

import httpx
from fastapi import APIRouter, Request

from app.config import APP_VERSION, get_settings

router = APIRouter(tags=["system"])

_GEMINI_PROBE: dict = {"at": 0.0, "status": ""}
_GEMINI_PROBE_TTL = 300.0


async def _gemini_status(s, gemini=None) -> str:
    """'ok' | 'invalid_key' | 'error_<code>' | 'unreachable', cached for 5 minutes.

    A key that exists but is rejected (revoked, deleted, wrong project) used to show as
    'configured'. One metadata call every 5 minutes; the key goes in a header, never a URL.
    """
    now = time.time()
    # Prefer the outcome of real traffic: no extra call to Google while scans are running.
    if gemini is not None and gemini.last_status and now - gemini.last_status_at < 3600:
        st = gemini.last_status
        return "ok" if st == "ok" else "invalid_key" if st == "invalid_api_key" else st
    # Otherwise probe once; a good result is trusted for an hour, a bad one re-checked after 5 minutes.
    ttl = 3600.0 if _GEMINI_PROBE["status"] == "ok" else _GEMINI_PROBE_TTL
    if _GEMINI_PROBE["status"] and now - _GEMINI_PROBE["at"] < ttl:
        return _GEMINI_PROBE["status"]
    try:
        async with httpx.AsyncClient(timeout=4) as c:
            r = await c.get(f"https://generativelanguage.googleapis.com/v1beta/models/{s.gemini_model}",
                            headers={"x-goog-api-key": s.gemini_api_key})
        status = "ok" if r.status_code == 200 else "invalid_key" if r.status_code in (400, 401, 403) else f"error_{r.status_code}"
    except httpx.HTTPError:
        status = "unreachable"
    _GEMINI_PROBE.update(at=now, status=status)
    return status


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
    checks["gemini"] = (await _gemini_status(s, getattr(request.app.state, "gemini", None))) if s.gemini_enabled else "not_configured"
    checks["geniffy"] = "configured" if s.geniffy_enabled else "not_configured"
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
