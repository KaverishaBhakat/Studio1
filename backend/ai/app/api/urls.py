"""Browser protection APIs used by the extension.

The quick check never waits on AI: it combines reviewed FRAUDX indicators,
the reputation provider (bounded) and lexical URL structure, within
URL_CHECK_TIMEOUT_SECONDS. Full investigations are a separate async scan.
"""
from __future__ import annotations

import asyncio
import hashlib
import time

from fastapi import APIRouter, Depends, Query, Request, Response

from app.agents.reputation import lookup_indicators
from app.config import get_settings
import base64
import secrets

from app.models.api import (Evidence, ExtensionSessionRequest, PairingCodeRequest, PairingExchangeRequest, RevokeRequest,
                            UrlCheckRequest, UrlCheckResponse)
from app.utils.errors import AppError
from app.security.auth import Authenticator, Principal, current_principal, current_user, get_authenticator
from app.services import risk_engine
from app.services.url_analysis import UrlRejected, analyze_url, lookup_targets
from app.services.site_inspector import inspect_site
from pydantic import BaseModel, Field
from app.utils.errors import AppError

router = APIRouter(tags=["browser protection"])

SESSION_TTL_SECONDS = 30 * 24 * 3600
STRUCTURE_SUSPICIOUS = 0.6  # any single structural indicator this strong -> SUSPICIOUS


def _ev_id(*parts: str) -> str:
    return "ev_" + hashlib.sha256("|".join(parts).encode()).hexdigest()[:12]


@router.post("/v1/url/check", response_model=UrlCheckResponse)
async def check_url(body: UrlCheckRequest, request: Request, principal: Principal = Depends(current_principal)) -> UrlCheckResponse:
    principal.require_scope("url:check")
    request.app.state.limiter.check(f"urlcheck:{principal.user_id}", 120, 60)
    s = get_settings()
    t0 = time.perf_counter()
    now = int(time.time() * 1000)
    try:
        facts = analyze_url(body.url)
    except UrlRejected as e:
        raise AppError(422, e.code)

    evidence: list[Evidence] = []
    if not facts.eligible_for_lookup:
        return UrlCheckResponse(requestId=body.requestId, verdict="UNKNOWN", enforcement={"action": "NONE", "reason": facts.ineligible_reason},
                                evidenceIds=[], evidence=[], normalizedUrl=None if facts.ineligible_reason == "CREDENTIALS_IN_URL" else facts.normalized,
                                checkedAt=now, expiresAt=now + 60_000, policyVersion=s.risk_policy_version,
                                providerStatus="ineligible", latencyMs=int((time.perf_counter() - t0) * 1000),
                                notice=f"Not checked externally ({facts.ineligible_reason}).")

    budget = s.url_check_timeout_seconds
    targets = lookup_targets(facts)
    try:
        indicators, rep = await asyncio.wait_for(asyncio.gather(
            lookup_indicators(request.app.state.convex, targets),
            request.app.state.reputation.check(facts, timeout=max(0.3, budget - 0.4)),
        ), timeout=budget)
    except asyncio.TimeoutError:
        indicators, rep = [], {"verdict": "UNKNOWN", "status": "unavailable", "sources": []}

    for ind in indicators:
        evidence.append(Evidence(evidenceId=_ev_id("indicator", ind["indicatorId"]), kind="reviewed_indicator", source=ind["source"],
                                 verdict=ind["verdict"], detail=f"Matches reviewed indicator for {ind['target']}", observedAt=ind["createdAt"],
                                 expiresAt=ind["expiresAt"], synthetic=ind.get("synthetic", False)))
    for src in rep.get("sources", []):
        if src.get("status") == "ok":
            evidence.append(Evidence(evidenceId=_ev_id("provider", src["provider"], str(src["observedAt"])), kind="provider", source=src["provider"],
                                     verdict=src["verdict"], detail=src.get("displayNotice") or src["verdict"], observedAt=src["observedAt"],
                                     expiresAt=src.get("expiresAt")))
    strongest = 0.0
    for ind in facts.indicators:
        if ind.get("informational") or ind["severity"] <= 0:
            continue
        strongest = max(strongest, ind["severity"])
        evidence.append(Evidence(evidenceId=_ev_id("structure", ind["type"], facts.registrable_domain), kind="url_structure", source="fraudx_url_analysis",
                                 verdict=None, detail=ind["detail"], observedAt=now))

    order = {"VERIFIED_MALICIOUS": 3, "SUSPICIOUS": 2, "NO_THREAT_DETECTED": 1, "UNKNOWN": 0}
    verdict = rep["verdict"]
    reviewed = None
    for ind in indicators:
        if order[ind["verdict"]] >= order[verdict]:
            verdict, reviewed = ind["verdict"], ind
    if strongest >= STRUCTURE_SUSPICIOUS and order[verdict] < order["SUSPICIOUS"]:
        verdict = "SUSPICIOUS"

    enforcement = risk_engine.enforcement(rep["verdict"], reviewed, "LOW")
    expires = min([e.expiresAt for e in evidence if e.expiresAt] + [now + 30 * 60_000])
    notice = {
        "VERIFIED_MALICIOUS": "This site may be harmful according to the listed sources.",
        "SUSPICIOUS": "This link shows warning signs. Investigate before entering any information.",
        "NO_THREAT_DETECTED": "No threat listing found. This does not mean the site is safe.",
        "UNKNOWN": "No reputation verdict is available for this link.",
    }[verdict]
    return UrlCheckResponse(
        requestId=body.requestId, verdict=verdict, enforcement=enforcement, evidenceIds=[e.evidenceId for e in evidence], evidence=evidence,
        normalizedUrl=facts.normalized, checkedAt=now, expiresAt=expires, policyVersion=s.risk_policy_version,
        providerStatus=rep.get("status", "unknown"), latencyMs=int((time.perf_counter() - t0) * 1000), notice=notice,
    )


@router.get("/v1/threat-feed")
async def threat_feed(request: Request, response: Response, since: int = Query(0, ge=0), principal: Principal = Depends(current_principal)) -> dict:
    """Incremental feed of *reviewed* indicators. DNR conditions are suggestions; the extension owns its rule ids and actions."""
    principal.require_scope("feed:read")
    request.app.state.limiter.check(f"feed:{principal.user_id}", 30, 60)
    feed = await request.app.state.convex.call("threats.feed", {"since": since, "now": int(time.time() * 1000)})
    for item in feed["add"]:
        item["dnrCondition"] = ({"requestDomains": [item["target"]], "resourceTypes": ["main_frame", "sub_frame"]} if item["scope"] == "domain"
                                else {"urlFilter": f"|{item['target']}", "resourceTypes": ["main_frame", "sub_frame"]})
    feed["policyVersion"] = get_settings().risk_policy_version
    response.headers["Cache-Control"] = "private, max-age=300"
    return feed


@router.post("/v1/extension/session", status_code=201)
async def create_extension_session(body: ExtensionSessionRequest, request: Request, principal: Principal = Depends(current_user),
                                   auth: Authenticator = Depends(get_authenticator)) -> dict:
    """Called from the signed-in dashboard to pair an extension. Returns a short-lived scoped token."""
    s = get_settings()
    sid = auth.new_session_id()
    session = await request.app.state.convex.call("extension.createSession", {
        "userId": principal.user_id, "sessionId": sid, "scopes": sorted(set(body.scopes)), "ttlSeconds": SESSION_TTL_SECONDS,
        **({"label": body.label} if body.label else {}),
    }, retries=0)
    token, exp = auth.issue_extension_token(principal.user_id, sid, sorted(set(body.scopes)), s.extension_token_ttl_seconds)
    return {"sessionId": sid, "token": token, "tokenExpiresAt": exp * 1000, "sessionExpiresAt": session["expiresAt"], "scopes": sorted(set(body.scopes))}


PAIRING_TTL_SECONDS = 600  # 10 minutes
EXTENSION_SCOPES = ["feed:read", "scan:create", "url:check"]
# Unambiguous alphabet (no 0/O/1/I/L) so codes can be typed by hand.
_PAIR_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def _normalize_code(code: str) -> str:
    return code.replace("-", "").strip().upper()


def _hash_code(code: str) -> str:
    return hashlib.sha256(("noxis-pairing:" + _normalize_code(code)).encode()).hexdigest()


def _s256(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")


@router.post("/v1/extension/pairing", status_code=201)
async def create_pairing_code(body: PairingCodeRequest, request: Request, principal: Principal = Depends(current_user)) -> dict:
    """Signed-in dashboard issues a one-time code (10 min, single use) bound to the extension's PKCE challenge.

    The code alone is useless: redeeming it also requires the verifier that never leaves the extension.
    """
    raw = "".join(secrets.choice(_PAIR_ALPHABET) for _ in range(8))
    res = await request.app.state.convex.call("extension.createPairingCode", {
        "userId": principal.user_id, "codeHash": _hash_code(raw), "codeChallenge": body.codeChallenge,
        "ttlSeconds": PAIRING_TTL_SECONDS, **({"label": body.label} if body.label else {}),
    }, retries=0)
    return {"pairingCode": f"{raw[:4]}-{raw[4:]}", "expiresAt": res["expiresAt"]}


@router.post("/v1/extension/pair")
async def exchange_pairing_code(body: PairingExchangeRequest, request: Request, auth: Authenticator = Depends(get_authenticator)) -> dict:
    """Extension redeems a pairing code + PKCE verifier for a scoped session token. Unauthenticated by design."""
    client = request.client.host if request.client else "unknown"
    request.app.state.limiter.check(f"pair:{client}", 10, 60)
    if len(_normalize_code(body.pairingCode)) != 8:
        raise AppError(400, "INVALID_PAIRING_CODE", "Pairing code is invalid, expired or already used.")
    consumed = await request.app.state.convex.call("extension.consumePairingCode", {
        "codeHash": _hash_code(body.pairingCode), "verifierChallenge": _s256(body.codeVerifier), "now": int(time.time() * 1000),
    }, retries=0)
    if not consumed:
        raise AppError(400, "INVALID_PAIRING_CODE", "Pairing code is invalid, expired or already used.")
    s = get_settings()
    user_id = consumed["ownerId"]
    sid = auth.new_session_id()
    label = body.label or consumed.get("label")
    session = await request.app.state.convex.call("extension.createSession", {
        "userId": user_id, "sessionId": sid, "scopes": EXTENSION_SCOPES, "ttlSeconds": SESSION_TTL_SECONDS,
        **({"label": label} if label else {}),
    }, retries=0)
    token, exp = auth.issue_extension_token(user_id, sid, EXTENSION_SCOPES, s.extension_token_ttl_seconds)
    return {"sessionId": sid, "token": token, "tokenExpiresAt": exp * 1000, "sessionExpiresAt": session["expiresAt"], "scopes": EXTENSION_SCOPES}


@router.post("/v1/extension/refresh")
async def refresh_extension_token(request: Request, principal: Principal = Depends(current_principal),
                                  auth: Authenticator = Depends(get_authenticator)) -> dict:
    """Exchanges a still-valid extension token for a new one while its session is live."""
    if principal.kind != "extension" or not principal.session_id:
        raise AppError(403, "EXTENSION_TOKEN_REQUIRED")
    token, exp = auth.issue_extension_token(principal.user_id, principal.session_id, sorted(principal.scopes), get_settings().extension_token_ttl_seconds)
    return {"token": token, "tokenExpiresAt": exp * 1000}


@router.post("/v1/extension/revoke", status_code=204)
async def revoke_extension(body: RevokeRequest, request: Request, principal: Principal = Depends(current_principal),
                           auth: Authenticator = Depends(get_authenticator)) -> None:
    """Dashboard users revoke any of their sessions; an extension may revoke only its own."""
    sid = body.sessionId or principal.session_id
    if not sid:
        raise AppError(422, "SESSION_ID_REQUIRED")
    if principal.kind == "extension" and sid != principal.session_id:
        raise AppError(403, "FORBIDDEN")
    await request.app.state.convex.call("extension.revokeForUser", {"userId": principal.user_id, "sessionId": sid})
    auth.forget_session(sid)


# ---------------------------------------------------------------- deep site scan

class DeepScanRequest(BaseModel):
    url: str = Field(..., min_length=3, max_length=2048)
    fresh: bool = False


_DEEP_CACHE: dict[str, tuple[float, dict]] = {}
_DEEP_CACHE_TTL = 600
_DEEP_INFLIGHT: dict[str, asyncio.Task] = {}


@router.post("/v1/url/deep-scan")
async def deep_scan(body: DeepScanRequest, request: Request, principal: Principal = Depends(current_principal)) -> dict:
    """Fetches the page on the server (never in the user's browser), analyses it and returns a scored report.

    Runs only when a user explicitly asks; never on navigation. Results are cached per URL for 10 minutes
    so repeated checks do not hit the target site or provider quotas again.
    """
    principal.require_scope("url:check")
    request.app.state.limiter.check(f"deepscan:{principal.user_id}", 12, 60)
    raw = body.url.strip()
    if "://" not in raw:
        raw = "https://" + raw
    try:
        facts = analyze_url(raw)
    except UrlRejected as e:
        raise AppError(422, e.code)
    key = facts.normalized
    now = time.time()
    hit = _DEEP_CACHE.get(key)
    if hit and not body.fresh and now - hit[0] < _DEEP_CACHE_TTL:
        return {**hit[1], "cached": True}
    task = _DEEP_INFLIGHT.get(key)
    if task is None:
        st = request.app.state
        task = asyncio.create_task(inspect_site(raw, reputation=st.reputation, convex=st.convex, gemini=st.gemini,
                                                gateway=st.gateway, lookup_indicators=lookup_indicators))
        _DEEP_INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _DEEP_INFLIGHT.pop(k, None))
    try:
        report = await asyncio.shield(task)
    except UrlRejected as e:
        raise AppError(422, e.code)
    if len(_DEEP_CACHE) > 500:
        for k in sorted(_DEEP_CACHE, key=lambda k: _DEEP_CACHE[k][0])[:100]:
            _DEEP_CACHE.pop(k, None)
    _DEEP_CACHE[key] = (now, report)
    return {**report, "cached": False}
