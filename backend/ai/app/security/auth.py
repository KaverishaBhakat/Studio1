"""Request authentication.

Two credential types are accepted:

1. Convex Auth access tokens (dashboard). Verified locally against the
   deployment JWKS (ES256, aud=convex-auth, iss={CONVEX_URL}/components/auth),
   then resolved to a user through the Convex `users:me` query. The JWT
   subject is a *session* id, so the Convex lookup is also what catches a
   signed-out or revoked session.
2. FRAUDX extension tokens (`fxe1.<payload>.<sig>`): short-lived, scoped,
   HMAC-signed by this service, tied to a revocable Convex `deviceSessions` row.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import secrets
import ssl
import time
from dataclasses import dataclass, field

import certifi
import jwt
from fastapi import Depends, Request

from app.config import Settings, get_settings
from app.services.convex import ConvexClient
from app.utils.errors import AppError

log = logging.getLogger("fraudx.auth")

EXT_PREFIX = "fxe1"
EXTENSION_SCOPES = {"url:check", "feed:read", "scan:create"}


@dataclass
class Principal:
    user_id: str
    role: str
    kind: str  # "user" | "extension"
    scopes: set[str] = field(default_factory=set)
    token: str | None = None
    session_id: str | None = None

    def require_scope(self, scope: str) -> None:
        if self.kind == "extension" and scope not in self.scopes:
            raise AppError(403, "INSUFFICIENT_SCOPE", f"token lacks scope {scope}")


class _TTLCache:
    def __init__(self, max_entries: int = 10_000) -> None:
        self._d: dict[str, tuple[float, object]] = {}
        self._max = max_entries

    def get(self, k: str):
        hit = self._d.get(k)
        if not hit:
            return None
        if hit[0] < time.time():
            self._d.pop(k, None)
            return None
        return hit[1]

    def put(self, k: str, v: object, ttl: float) -> None:
        if len(self._d) >= self._max:
            now = time.time()
            for key in [key for key, (exp, _) in self._d.items() if exp < now] or list(self._d)[: self._max // 10]:
                self._d.pop(key, None)
        self._d[k] = (time.time() + ttl, v)


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


class Authenticator:
    def __init__(self, settings: Settings, convex: ConvexClient) -> None:
        self._s = settings
        self._convex = convex
        # PyJWKClient fetches with urllib, which on python.org macOS builds trusts no CAs unless
        # SSL_CERT_FILE is set; use certifi's bundle (same as httpx) so cloud JWKS always loads.
        self._jwks = jwt.PyJWKClient(f"{settings.convex_url}/.well-known/jwks.json", cache_keys=True, lifespan=600,
                                     ssl_context=ssl.create_default_context(cafile=certifi.where()))
        self._issuer = f"{settings.convex_url}/components/auth"
        self._user_cache = _TTLCache()
        self._session_cache = _TTLCache()

    # ----------------------------------------------------------- Convex Auth
    def _verify_jwt(self, token: str) -> dict:
        try:
            key = self._jwks.get_signing_key_from_jwt(token)
            return jwt.decode(
                token, key.key, algorithms=["ES256"], audience="convex-auth", issuer=self._issuer,
                options={"require": ["exp", "iat", "sub", "aud", "iss"]},
            )
        except jwt.ExpiredSignatureError:
            raise AppError(401, "TOKEN_EXPIRED")
        except jwt.PyJWKClientError as e:
            # Not the user's fault: we could not load the deployment's signing keys.
            log.error("could not load Convex JWKS: %s", str(e)[:200])
            raise AppError(401, "INVALID_TOKEN")
        except jwt.PyJWTError as e:
            log.info("rejected Convex token: %s", type(e).__name__)
            raise AppError(401, "INVALID_TOKEN")

    async def user_from_convex_token(self, token: str) -> Principal:
        claims = await asyncio.to_thread(self._verify_jwt, token)
        cache_key = hashlib.sha256(token.encode()).hexdigest()
        cached = self._user_cache.get(cache_key)
        if cached is None:
            me = await self._convex.user_query("users:me", {}, token)
            if not me:
                raise AppError(401, "UNAUTHENTICATED")
            cached = (me["userId"], me["role"])
            # Re-check the session at least every 30 s (and never past token expiry).
            self._user_cache.put(cache_key, cached, max(1.0, min(30.0, claims["exp"] - time.time())))
        user_id, role = cached  # type: ignore[misc]
        return Principal(user_id=user_id, role=role, kind="user", token=token)

    # ----------------------------------------------------------- extension tokens
    def issue_extension_token(self, user_id: str, session_id: str, scopes: list[str], ttl: int) -> tuple[str, int]:
        exp = int(time.time()) + ttl
        payload = _b64(json.dumps({"sid": session_id, "uid": user_id, "scp": sorted(scopes), "exp": exp}, separators=(",", ":")).encode())
        sig = hmac.new(self._s.extension_token_secret.encode(), f"{EXT_PREFIX}.{payload}".encode(), hashlib.sha256).hexdigest()
        return f"{EXT_PREFIX}.{payload}.{sig}", exp

    @staticmethod
    def new_session_id() -> str:
        return secrets.token_urlsafe(24)

    async def principal_from_extension_token(self, token: str) -> Principal:
        parts = token.split(".")
        if len(parts) != 3 or parts[0] != EXT_PREFIX:
            raise AppError(401, "INVALID_TOKEN")
        expected = hmac.new(self._s.extension_token_secret.encode(), f"{EXT_PREFIX}.{parts[1]}".encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, parts[2]):
            raise AppError(401, "INVALID_TOKEN")
        try:
            payload = json.loads(_unb64(parts[1]))
        except ValueError:
            raise AppError(401, "INVALID_TOKEN")
        if int(payload.get("exp", 0)) <= time.time():
            raise AppError(401, "TOKEN_EXPIRED")
        sid = str(payload["sid"])
        session = self._session_cache.get(sid)
        if session is None:
            session = await self._convex.call("extension.checkSession", {"sessionId": sid, "now": int(time.time() * 1000)})
            # Revocation takes effect within 15 s.
            self._session_cache.put(sid, session or False, 15.0)
        if not session or session["ownerId"] != payload["uid"]:
            raise AppError(401, "SESSION_REVOKED")
        scopes = set(payload.get("scp", [])) & set(session["scopes"]) & EXTENSION_SCOPES
        return Principal(user_id=payload["uid"], role="user", kind="extension", scopes=scopes, session_id=sid)

    def forget_session(self, session_id: str) -> None:
        self._session_cache.put(session_id, False, 15.0)

    async def authenticate(self, authorization: str | None) -> Principal:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise AppError(401, "UNAUTHENTICATED")
        token = authorization[7:].strip()
        if token.startswith(f"{EXT_PREFIX}."):
            return await self.principal_from_extension_token(token)
        return await self.user_from_convex_token(token)


def get_authenticator(request: Request) -> Authenticator:
    return request.app.state.authenticator


async def current_principal(request: Request, auth: Authenticator = Depends(get_authenticator)) -> Principal:
    principal = await auth.authenticate(request.headers.get("authorization"))
    request.state.principal = principal
    return principal


async def current_user(principal: Principal = Depends(current_principal)) -> Principal:
    """Dashboard-only routes: extension tokens are refused."""
    if principal.kind != "user":
        raise AppError(403, "USER_TOKEN_REQUIRED")
    return principal


def settings_dep() -> Settings:
    return get_settings()
