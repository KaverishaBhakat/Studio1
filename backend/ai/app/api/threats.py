"""Intelligence APIs: campaigns, graph, pattern search, reviewer moderation."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.models.api import PatternSearch, ReviewDecision
from app.security.auth import Principal, current_user
from app.services.gemini import GeminiUnavailable
from app.services.url_analysis import extract_urls, analyze_url, UrlRejected
from app.utils.errors import AppError

router = APIRouter(tags=["intelligence"])


@router.get("/v1/campaigns")
async def list_campaigns(request: Request, principal: Principal = Depends(current_user)) -> list:
    return await request.app.state.convex.call("campaigns.listInternal")


@router.get("/v1/campaigns/{campaign_id}")
async def get_campaign(campaign_id: str, request: Request, principal: Principal = Depends(current_user)) -> dict:
    return await request.app.state.convex.call("campaigns.getInternal", {"campaignId": campaign_id})


@router.get("/v1/campaigns/{campaign_id}/graph")
async def campaign_graph(campaign_id: str, request: Request, principal: Principal = Depends(current_user)) -> dict:
    """React Flow compatible graph (nodes/edges/metadata). Other users' reports appear only as redacted nodes."""
    return await request.app.state.convex.call("campaigns.graphForUser", {"userId": principal.user_id, "campaignId": campaign_id})


@router.post("/v1/patterns/search")
async def search_patterns(body: PatternSearch, request: Request, principal: Principal = Depends(current_user)) -> dict:
    request.app.state.limiter.check(f"patterns:{principal.user_id}", 30, 60)
    text = request.app.state.gateway.redact(body.text).redacted_text
    convex, gemini = request.app.state.convex, request.app.state.gemini
    domains = []
    for u in extract_urls(text):
        try:
            domains.append(analyze_url(u).registrable_domain)
        except UrlRejected:
            pass
    vector, status = [], "not_attempted"
    if gemini.enabled and body.consent.externalAi:
        try:
            [vec] = await gemini.embed([text], "RETRIEVAL_QUERY")
            vector = await convex.call("patterns.vectorSearch", {"vector": vec, "limit": body.limit, **({"category": body.category} if body.category else {})})
            status = "ok"
        except GeminiUnavailable as e:
            status = f"embedding_unavailable:{e}"
    exact = await convex.call("patterns.exactMatch", {"text": text, "domains": domains, "limit": body.limit, **({"category": body.category} if body.category else {})})
    return {"vector": vector, "exact": exact, "vectorStatus": status,
            "note": "Similarity scores measure textual resemblance to reviewed patterns; they are not fraud probabilities."}


@router.post("/v1/review/indicators/{indicator_id}")
async def review_indicator(indicator_id: str, body: ReviewDecision, request: Request, principal: Principal = Depends(current_user)) -> dict:
    if body.decision not in ("approve", "reject", "revoke"):
        raise AppError(422, "INVALID_DECISION")
    return await request.app.state.convex.call("threats.reviewForUser", {"userId": principal.user_id, "indicatorId": indicator_id,
                                                                         "decision": body.decision, **({"notes": body.notes} if body.notes else {})})


@router.post("/v1/review/edges/{edge_id}")
async def review_edge(edge_id: str, body: ReviewDecision, request: Request, principal: Principal = Depends(current_user)) -> dict:
    if body.decision not in ("approve", "remove"):
        raise AppError(422, "INVALID_DECISION")
    return await request.app.state.convex.call("campaigns.reviewEdgeForUser", {"userId": principal.user_id, "edgeId": edge_id,
                                                                               "decision": body.decision, **({"notes": body.notes} if body.notes else {})})
