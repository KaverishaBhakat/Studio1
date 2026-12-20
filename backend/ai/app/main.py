"""NOXIS Core — FastAPI service."""
from __future__ import annotations

import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api import incidents, internal, memory, privacy, scans, system, threats, urls
from app.config import APP_VERSION, get_settings
from app.security.auth import Authenticator
from app.security.rate_limit import RateLimiter
from app.security.signing import NonceCache
from app.services.convex import ConvexClient
from app.services.gemini import GeminiService
from app.services.geniffy_memory import GeniffyMemoryService
from app.services.jobs import JobRunner
from app.services.redaction import get_gateway
from app.services.reputation import ReputationService
from app.utils.errors import AppError
from app.utils.logging import configure_logging

logger = logging.getLogger("fraudx")


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()  # raises on invalid/missing configuration
    configure_logging(s.log_level)
    convex = ConvexClient(s)
    gemini = GeminiService(s)
    geniffy = GeniffyMemoryService(s)
    reputation = ReputationService(s, convex)
    gateway = get_gateway()
    app.state.convex = convex
    app.state.gemini = gemini
    app.state.geniffy = geniffy
    app.state.reputation = reputation
    app.state.gateway = gateway
    app.state.authenticator = Authenticator(s, convex)
    app.state.nonces = NonceCache(s.internal_request_max_age_seconds * 2)
    app.state.limiter = RateLimiter()
    app.state.runner = JobRunner(s, convex, gemini, reputation, gateway, geniffy=geniffy)
    logger.info("fraudx started", extra={"fields": {"env": s.app_env, "gemini": s.gemini_enabled, "geniffy": s.geniffy_enabled,
                                                     "reputation": s.reputation_provider or "none",
                                                     "privacyEngine": gateway.engine}})
    yield
    await app.state.runner.drain()
    await geniffy.aclose()
    await reputation.aclose()
    await convex.aclose()


class _BodyTooLarge(Exception):
    pass


class BodyLimitMiddleware:
    """Caps every request body (Starlette's default is unlimited). Pure ASGI so uploads are never buffered past the cap."""

    def __init__(self, app, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        declared = dict(scope.get("headers") or []).get(b"content-length")
        if declared is not None and (not declared.isdigit() or int(declared) > self.max_bytes):
            return await self._reject(scope, send)
        seen = 0
        started = False

        async def limited_receive():
            nonlocal seen
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > self.max_bytes:
                    raise _BodyTooLarge()
            return msg

        async def tracking_send(msg):
            nonlocal started
            if msg["type"] == "http.response.start":
                started = True
            await send(msg)

        try:
            await self.app(scope, limited_receive, tracking_send)
        except _BodyTooLarge:
            if not started:
                await self._reject(scope, send)

    async def _reject(self, scope, send):
        rid = (scope.get("state") or {}).get("request_id")
        resp = JSONResponse({"error": {"code": "REQUEST_TOO_LARGE", "message": "Request body exceeds the allowed size.", "requestId": rid}},
                            status_code=413)
        await resp(scope, None, send)


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        title="NOXIS Core API",
        version=APP_VERSION,
        description="Agentic digital trust and safety backend. Detect. Protect. Prevent.",
        lifespan=lifespan,
        docs_url=None if s.is_production else "/docs",
        redoc_url=None,
        openapi_url=None if s.is_production else "/openapi.json",
    )
    # Innermost of the custom middleware, so the 413 still gets request id + security headers.
    app.add_middleware(BodyLimitMiddleware, max_bytes=s.max_upload_bytes + 256 * 1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        # Chrome extension origins are added explicitly via ALLOWED_ORIGINS (chrome-extension://<id>).
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["authorization", "content-type", "x-request-id"],
        max_age=600,
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id", "")
        rid = rid if rid.replace("-", "").isalnum() and len(rid) <= 64 else secrets.token_hex(8)
        request.state.request_id = rid
        response = await call_next(request)
        response.headers["x-request-id"] = rid
        response.headers["x-content-type-options"] = "nosniff"
        response.headers["referrer-policy"] = "no-referrer"
        response.headers["x-frame-options"] = "DENY"
        if "cache-control" not in response.headers:
            response.headers["cache-control"] = "no-store"
        return response

    def envelope(request: Request, status: int, code: str, message: str, details: dict | None = None) -> JSONResponse:
        body = {"error": {"code": code, "message": message, "requestId": getattr(request.state, "request_id", None)}}
        if details:
            body["error"]["details"] = details
        return JSONResponse(body, status_code=status)

    @app.exception_handler(AppError)
    async def app_error(request: Request, exc: AppError):
        return envelope(request, exc.status, exc.code, exc.message, exc.details)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        fields = [".".join(str(p) for p in e["loc"][1:]) for e in exc.errors()][:10]
        logger.info("request validation failed on %s: fields=%s types=%s", request.url.path, fields, [e.get("type") for e in exc.errors()][:10])
        return envelope(request, 422, "INVALID_REQUEST", "Request validation failed", {"fields": fields})

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        return envelope(request, exc.status_code, "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR", str(exc.detail) if exc.status_code < 500 else "error")

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        logger.exception("unhandled error: %s", type(exc).__name__)
        return envelope(request, 500, "INTERNAL_ERROR", "An internal error occurred")

    for r in (system.router, internal.router, memory.router, scans.router, urls.router, threats.router, privacy.router, incidents.router):
        app.include_router(r)
    return app


app = create_app()
