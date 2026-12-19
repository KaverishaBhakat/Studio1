"""Signed service-to-service endpoints (Convex -> FastAPI)."""
from __future__ import annotations

import json

from fastapi import APIRouter, Request
from pydantic import BaseModel, ValidationError

from app.config import get_settings
from app.security.signing import SignatureError, verify_request
from app.utils.errors import AppError

router = APIRouter(prefix="/internal", tags=["internal"], include_in_schema=False)


class Job(BaseModel):
    scanId: str
    ownerId: str
    attempt: int
    status: str
    inputType: str
    redactedInput: str
    language: str
    consent: dict
    privacy: dict
    qr: dict | None = None
    imageUrl: str | None = None


@router.post("/jobs", status_code=202)
async def receive_job(request: Request) -> dict:
    s = get_settings()
    body = (await request.body()).decode("utf-8", errors="strict")
    try:
        verify_request(s.internal_signing_secret, s.internal_request_max_age_seconds, request.app.state.nonces,
                       request.headers.get("x-fraudx-timestamp", ""), request.headers.get("x-fraudx-nonce", ""),
                       request.headers.get("x-fraudx-signature", ""), body)
    except SignatureError as e:
        raise AppError(409 if e.code == "REPLAYED_REQUEST" else 401, e.code)
    try:
        job = Job.model_validate(json.loads(body)["job"])
    except (ValueError, KeyError, ValidationError):
        raise AppError(400, "INVALID_JOB")
    if job.attempt < 1 or job.attempt > 2:
        raise AppError(400, "INVALID_ATTEMPT")
    outcome = request.app.state.runner.accept(job.model_dump())
    return {"accepted": outcome == "accepted", "duplicate": outcome == "duplicate", "scanId": job.scanId, "attempt": job.attempt}
