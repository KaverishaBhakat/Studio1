"""Convex client. FastAPI keeps no persistent state: everything goes through here.

- `call(op, args)`: signed POST to the Convex HTTP action `/internal/call`, an allowlist of internal functions.
- `event(op, args)`: signed POST to `/internal/events` for job-lifecycle callbacks.
- `user_query(path, args, token)`: public Convex query run as the user (Convex Auth token).
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import httpx

from app.config import Settings
from app.security.signing import signed_headers
from app.utils.errors import AppError, UpstreamUnavailable

logger = logging.getLogger("fraudx.convex")

_STATUS_FOR_CODE = {"NOT_FOUND": 404, "FORBIDDEN": 403, "UNAUTHENTICATED": 401, "RATE_LIMITED": 429}


class ConvexClient:
    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self._s = settings
        self._http = client or httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=5.0))

    async def aclose(self) -> None:
        await self._http.aclose()

    async def _signed(self, path: str, op: str, args: dict[str, Any], retries: int) -> Any:
        body = json.dumps({"op": op, "args": args}, separators=(",", ":"), ensure_ascii=False)
        last: Exception | None = None
        for attempt in range(retries + 1):
            # Fresh nonce per attempt: a retried request is a new request.
            headers = signed_headers(self._s.internal_signing_secret, body)
            try:
                res = await self._http.post(f"{self._s.convex_site_url}{path}", content=body.encode(), headers=headers)
            except httpx.HTTPError as e:
                last = e
                await asyncio.sleep(0.3 * (attempt + 1))
                continue
            if res.status_code >= 500:
                last = RuntimeError(f"convex {res.status_code}")
                await asyncio.sleep(0.3 * (attempt + 1))
                continue
            try:
                data = res.json()
            except ValueError:
                raise UpstreamUnavailable("Convex")
            if data.get("ok"):
                return data.get("result")
            err = data.get("error") or {}
            code = str(err.get("code", "CONVEX_ERROR"))
            status = _STATUS_FOR_CODE.get(code, 400 if res.status_code < 500 else 502)
            if res.status_code == 401 and code in {"BAD_SIGNATURE", "EXPIRED_REQUEST", "BAD_SIGNATURE_HEADERS"}:
                logger.error("convex rejected service signature: %s", code)
                raise UpstreamUnavailable("Convex")
            details = {k: v for k, v in err.items() if k in {"retryAfterMs", "missing", "status"}}
            raise AppError(status, code, details=details)
        logger.warning("convex call failed after retries: %s (%s)", op, type(last).__name__)
        raise UpstreamUnavailable("Convex")

    async def call(self, op: str, args: dict[str, Any] | None = None, retries: int = 2) -> Any:
        return await self._signed("/internal/call", op, args or {}, retries)

    async def event(self, op: str, args: dict[str, Any], retries: int = 3) -> Any:
        return await self._signed("/internal/events", op, args, retries)

    async def user_query(self, path: str, args: dict[str, Any], token: str) -> Any:
        try:
            res = await self._http.post(
                f"{self._s.convex_url}/api/query",
                json={"path": path, "args": args, "format": "json"},
                headers={"authorization": f"Bearer {token}"},
            )
        except httpx.HTTPError:
            raise UpstreamUnavailable("Convex")
        data = res.json() if res.headers.get("content-type", "").startswith("application/json") else {}
        if data.get("status") == "success":
            return data.get("value")
        code = (data.get("errorData") or {}).get("code") if isinstance(data.get("errorData"), dict) else None
        if code:
            raise AppError(_STATUS_FOR_CODE.get(code, 400), code)
        raise UpstreamUnavailable("Convex")

    async def upload_file(self, data: bytes, content_type: str) -> str:
        url = await self.call("scans.generateUploadUrl")
        try:
            res = await self._http.post(url, content=data, headers={"content-type": content_type})
            res.raise_for_status()
        except httpx.HTTPError:
            raise UpstreamUnavailable("Convex storage")
        return res.json()["storageId"]

    async def download_storage(self, url: str, max_bytes: int) -> bytes:
        """Downloads a file from this deployment's storage only (SSRF guard)."""
        base = httpx.URL(self._s.convex_url)
        target = httpx.URL(url)
        if (target.scheme, target.host, target.port) != (base.scheme, base.host, base.port):
            raise AppError(400, "STORAGE_URL_REJECTED")
        async with self._http.stream("GET", url) as res:
            res.raise_for_status()
            chunks, total = [], 0
            async for chunk in res.aiter_bytes():
                total += len(chunk)
                if total > max_bytes:
                    raise AppError(413, "FILE_TOO_LARGE")
                chunks.append(chunk)
        return b"".join(chunks)
