"""Privacy Guardian and identity consistency APIs. Original sensitive values are never echoed back."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.models.api import IdentityRequest, PrivacyRequest
from app.security.auth import Principal, current_user
from app.services.identity import analyze_identity
from app.services.url_analysis import UrlRejected, analyze_url, extract_urls
from app.utils.errors import AppError

router = APIRouter(tags=["privacy and identity"])


@router.post("/v1/privacy/analyze")
async def privacy_analyze(body: PrivacyRequest, request: Request, principal: Principal = Depends(current_user)) -> dict:
    """Redaction preview: entity types and positions, plus the redacted text the user would share."""
    request.app.state.limiter.check(f"privacy:{principal.user_id}", 60, 60)
    r = request.app.state.gateway.redact(body.text)
    return {"detectedTypes": r.detected_types, "redactedCount": r.redacted_count, "entities": r.entities,
            "redactedPreview": r.redacted_text, "engine": r.engine, "limitations": r.limitations}


@router.post("/v1/privacy/redact")
async def privacy_redact(body: PrivacyRequest, request: Request, principal: Principal = Depends(current_user)) -> dict:
    request.app.state.limiter.check(f"privacy:{principal.user_id}", 60, 60)
    r = request.app.state.gateway.redact(body.text)
    return {"redactedText": r.redacted_text, "detectedTypes": r.detected_types, "redactedCount": r.redacted_count}


@router.post("/v1/identity/analyze")
async def identity_analyze(body: IdentityRequest, request: Request, principal: Principal = Depends(current_user)) -> dict:
    request.app.state.limiter.check(f"identity:{principal.user_id}", 60, 60)
    gateway = request.app.state.gateway
    parts = [body.text]
    if body.senderEmail:
        parts.append(f"From: {body.senderEmail}")
    text = gateway.redact("\n".join(p for p in parts if p)).redacted_text
    domains = []
    for u in body.links + extract_urls(text):
        try:
            f = analyze_url(u)
        except UrlRejected:
            continue
        if not f.is_ip and f.registrable_domain not in domains:
            domains.append(f.registrable_domain)
    if not text.strip() and not domains:
        raise AppError(422, "EMPTY_INPUT")
    result = analyze_identity(text, domains, [body.claimedOrganization] if body.claimedOrganization else None)
    result["findings"] = [f.model_dump() for f in result["findings"]]
    return result
