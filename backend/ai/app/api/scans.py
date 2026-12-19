"""Investigation APIs. Raw input is redacted here and never persisted or sent onward unredacted."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Query, Request
from pydantic import ValidationError

from app.config import get_settings
from app.models.api import Consent, ScanCreate, ScanCreated
from app.security.auth import Principal, current_principal
from app.services.images import sanitize_image
from app.services.language import detect_language
from app.services.qr_decoder import decode_qr
from app.services.url_analysis import redact_query
from app.utils.errors import AppError
import logging

log = logging.getLogger("fraudx.scans")

router = APIRouter(prefix="/v1/scans", tags=["investigations"])


def _redact_qr(qr: dict, gateway) -> dict:
    out = []
    for p in qr.get("payloads", []):
        p = dict(p)
        if p.get("type") == "url":
            p["url"] = redact_query(p["url"])
        if p.get("raw"):
            p["raw"] = gateway.redact(p["raw"]).redacted_text
        out.append(p)
    return {**qr, "payloads": out}


async def _parse(request: Request) -> tuple[ScanCreate, bytes | None]:
    ctype = request.headers.get("content-type", "")
    s = get_settings()
    if ctype.startswith("multipart/form-data"):
        form = await request.form(max_files=1, max_fields=10)
        upload = form.get("file")
        data = None
        if upload is not None and hasattr(upload, "read"):
            data = await upload.read(s.max_upload_bytes + 1)
        try:
            consent = Consent.model_validate(json.loads(str(form.get("consent") or "{}")))
            body = ScanCreate(inputType=str(form.get("inputType") or "screenshot"), text=str(form.get("text") or ""),
                              consent=consent, preferredLanguage=form.get("preferredLanguage") or None)  # type: ignore[arg-type]
        except (ValidationError, ValueError):
            raise AppError(422, "INVALID_REQUEST")
        return body, data
    try:
        return ScanCreate.model_validate(await request.json()), None
    except (ValidationError, ValueError):
        raise AppError(422, "INVALID_REQUEST")


@router.post("", status_code=202, response_model=ScanCreated)
async def create_scan(request: Request, principal: Principal = Depends(current_principal)) -> ScanCreated:
    """Creates an investigation. JSON for text/URLs; multipart (`file`, `inputType`, `text`, `consent` JSON) for images."""
    principal.require_scope("scan:create")
    s = get_settings()
    body, image = await _parse(request)
    gateway = request.app.state.gateway
    convex = request.app.state.convex

    red = gateway.redact(body.text)
    limitations = list(red.limitations)
    qr = None
    storage_id = None
    image_info = None
    if image is not None:
        png, image_info = sanitize_image(image, s.max_upload_bytes, s.max_image_pixels)
        qr = _redact_qr(decode_qr(png), gateway)
        if body.consent.externalImage:
            storage_id = await convex.upload_file(png, "image/png")
            limitations.append("Image metadata was removed. Sensitive regions inside the image cannot be masked locally; you consented to Gemini processing it.")
        else:
            limitations.append("The image was decoded locally for QR codes only and was not stored or sent to any external service.")
    elif body.inputType in ("screenshot", "qr"):
        raise AppError(422, "IMAGE_REQUIRED")
    if not red.redacted_text.strip() and image is None:
        raise AppError(422, "EMPTY_INPUT")
    if image is not None and not red.redacted_text.strip() and not (qr or {}).get("payloads") and not storage_id:
        # Nothing to investigate: the image is used only for local QR decoding, and no code was readable.
        raise AppError(422, "QR_NOT_FOUND",
                       "No QR code could be read from this image. Upload a sharper or closer image of the code, "
                       "paste the link or message as text, or allow image analysis so Gemini can read the screenshot.")

    lang = detect_language(red.redacted_text)["language"]
    args = {
        "userId": principal.user_id,
        "inputType": body.inputType,
        "redactedInput": red.redacted_text,
        "language": body.preferredLanguage or (lang if lang in ("en", "hi", "bn") else "en"),
        "consent": body.consent.model_dump(),
        "privacy": {"detectedTypes": red.detected_types, "redactedCount": red.redacted_count, "limitations": limitations},
        "source": "extension" if principal.kind == "extension" else "api",
        "preEvents": [],
    }
    if storage_id:
        args["imageStorageId"] = storage_id
    if qr is not None:
        args["qr"] = {**qr, "image": image_info}
    # Not retried: creation is not idempotent.
    scan_id = await convex.call("scans.createForUser", args, retries=0)
    await _start_locally(request, scan_id)
    return ScanCreated(scanId=scan_id, status="queued", privacy=args["privacy"], qr=args.get("qr"))


async def _start_locally(request: Request, scan_id: str) -> None:
    """Start the job in this process as well as via Convex's signed dispatch.

    Convex dispatches every new scan to BACKEND_URL/internal/jobs. When Convex runs in
    the cloud and this API runs on a laptop, that callback cannot reach us, so the API
    also starts the job itself. The runner dedupes on (scanId, attempt), so whichever
    arrives second is a no-op. Failure here is non-fatal: Convex dispatch and the
    stale-job cron remain the fallback.
    """
    from app.api.internal import Job  # local import avoids a cycle at module load

    try:
        payload = await request.app.state.convex.call("scans.jobPayload", {"scanId": scan_id})
        if payload and payload.get("status") == "queued":
            request.app.state.runner.accept(Job.model_validate(payload).model_dump())
    except Exception as e:  # noqa: BLE001 - fallback path, never fail scan creation
        log.warning("local job start skipped for %s: %s", scan_id, type(e).__name__)


@router.get("")
async def list_scans(request: Request, cursor: str | None = Query(None, max_length=500), limit: int = Query(20, ge=1, le=100),
                     principal: Principal = Depends(current_principal)) -> dict:
    principal.require_scope("scan:create")
    return await request.app.state.convex.call("scans.listForUser", {"userId": principal.user_id, "cursor": cursor, "numItems": limit})


@router.get("/{scan_id}")
async def get_scan(scan_id: str, request: Request, principal: Principal = Depends(current_principal)) -> dict:
    principal.require_scope("scan:create")
    return await request.app.state.convex.call("scans.getForUser", {"userId": principal.user_id, "scanId": _id(scan_id)})


@router.get("/{scan_id}/findings")
async def get_findings(scan_id: str, request: Request, principal: Principal = Depends(current_principal)) -> list:
    principal.require_scope("scan:create")
    return await request.app.state.convex.call("scans.findingsForUser", {"userId": principal.user_id, "scanId": _id(scan_id)})


@router.get("/{scan_id}/events")
async def get_events(scan_id: str, request: Request, after: int = Query(-1, ge=-1), principal: Principal = Depends(current_principal)) -> list:
    principal.require_scope("scan:create")
    return await request.app.state.convex.call("scans.eventsForUser", {"userId": principal.user_id, "scanId": _id(scan_id), "afterSeq": after})


@router.get("/{scan_id}/report")
async def get_report(scan_id: str, request: Request, principal: Principal = Depends(current_principal)) -> dict:
    principal.require_scope("scan:create")
    return await request.app.state.convex.call("scans.reportForUser", {"userId": principal.user_id, "scanId": _id(scan_id)})


@router.delete("/{scan_id}", status_code=204)
async def delete_scan(scan_id: str, request: Request, principal: Principal = Depends(current_principal)) -> None:
    if principal.kind != "user":
        raise AppError(403, "USER_TOKEN_REQUIRED")
    await request.app.state.convex.call("scans.removeForUser", {"userId": principal.user_id, "scanId": _id(scan_id)})


def _id(value: str) -> str:
    if not value.isalnum() or not 10 <= len(value) <= 64:
        raise AppError(404, "NOT_FOUND")
    return value
