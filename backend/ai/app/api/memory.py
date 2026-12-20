"""Per-user Geniffy memory inspection, correction, and Forget-me erasure endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.security.auth import Principal, current_user
from app.services.geniffy_memory import space_name

router = APIRouter(tags=["memory"])


class CorrectMemoryRequest(BaseModel):
    memoryId: int = Field(..., ge=1)
    text: str = Field(..., min_length=1, max_length=4000)


@router.get("/v1/memory")
async def get_memory(request: Request, principal: Principal = Depends(current_user), cue: str = "") -> dict:
    """List the authenticated user's Geniffy memories and current briefing."""
    request.app.state.limiter.check(f"memory:{principal.user_id}", 60, 60)
    geniffy = request.app.state.geniffy
    sname = space_name(principal.user_id)
    if not geniffy.enabled:
        return {"enabled": False, "space": sname, "briefing": "", "memories": []}
    briefing = await geniffy.briefing(principal.user_id, cue or "user security preferences and past scans")
    memories = await geniffy.list_memories(principal.user_id, limit=20)
    return {"enabled": True, "space": sname, "briefing": briefing, "memories": memories}


@router.post("/v1/memory/correct")
async def correct_memory(
    body: CorrectMemoryRequest,
    request: Request,
    principal: Principal = Depends(current_user),
) -> dict:
    """Correct an inaccurate memory in the authenticated user's Geniffy space."""
    request.app.state.limiter.check(f"memory:{principal.user_id}", 30, 60)
    redacted = request.app.state.gateway.redact(body.text).redacted_text
    return await request.app.state.geniffy.correct_memory(principal.user_id, body.memoryId, redacted)


@router.delete("/v1/memory")
async def forget_me(request: Request, principal: Principal = Depends(current_user)) -> dict:
    """Forget me: permanently erase the authenticated user's Geniffy space."""
    request.app.state.limiter.check(f"memory:{principal.user_id}", 10, 60)
    return await request.app.state.geniffy.forget_user(principal.user_id)
