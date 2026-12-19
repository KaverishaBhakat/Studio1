"""HMAC-SHA256 request signing between Convex and FastAPI.

Canonical string: f"{timestamp}.{nonce}.{body}"; hex signature. Matches convex/lib/hmac.ts.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import threading
import time

_TS = re.compile(r"^\d{9,12}$")
_NONCE = re.compile(r"^[0-9a-f]{32}$")
_SIG = re.compile(r"^[0-9a-f]{64}$")


def sign(secret: str, timestamp: str, nonce: str, body: str) -> str:
    return hmac.new(secret.encode(), f"{timestamp}.{nonce}.{body}".encode(), hashlib.sha256).hexdigest()


def signed_headers(secret: str, body: str) -> dict[str, str]:
    ts = str(int(time.time()))
    nonce = secrets.token_hex(16)
    return {
        "x-fraudx-timestamp": ts,
        "x-fraudx-nonce": nonce,
        "x-fraudx-signature": sign(secret, ts, nonce, body),
        "content-type": "application/json",
    }


class NonceCache:
    """In-process replay cache. Entries live for 2x the max request age.

    Single-instance by design (Render runs one instance here). Duplicate jobs
    that slip past a restart are still harmless: Convex rejects any callback
    whose attempt number is not the scan's current attempt.
    """

    def __init__(self, ttl_seconds: int, max_entries: int = 100_000) -> None:
        self._ttl = ttl_seconds
        self._max = max_entries
        self._seen: dict[str, float] = {}
        self._lock = threading.Lock()

    def consume(self, nonce: str) -> bool:
        now = time.time()
        with self._lock:
            if len(self._seen) > self._max or len(self._seen) % 1000 == 0:
                for k in [k for k, exp in self._seen.items() if exp < now]:
                    del self._seen[k]
            if nonce in self._seen and self._seen[nonce] >= now:
                return False
            self._seen[nonce] = now + self._ttl
            return True


class SignatureError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def verify_request(
    secret: str, max_age: int, nonces: NonceCache, timestamp: str, nonce: str, signature: str, body: str
) -> None:
    if not _TS.match(timestamp or "") or not _NONCE.match(nonce or "") or not _SIG.match(signature or ""):
        raise SignatureError("BAD_SIGNATURE_HEADERS")
    if abs(time.time() - int(timestamp)) > max_age:
        raise SignatureError("EXPIRED_REQUEST")
    if not hmac.compare_digest(sign(secret, timestamp, nonce, body), signature):
        raise SignatureError("BAD_SIGNATURE")
    if not nonces.consume(nonce):
        raise SignatureError("REPLAYED_REQUEST")
