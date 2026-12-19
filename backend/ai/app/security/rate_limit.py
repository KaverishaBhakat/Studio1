"""In-process sliding-window limiter for cheap per-request limits.

Durable, cross-instance limits for expensive operations (scan creation,
incidents, extension sessions) are enforced in Convex.
"""
from __future__ import annotations

import time
from collections import deque

from app.utils.errors import AppError


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}

    def check(self, key: str, limit: int, window_seconds: float) -> None:
        now = time.monotonic()
        q = self._hits.setdefault(key, deque())
        while q and q[0] <= now - window_seconds:
            q.popleft()
        if len(q) >= limit:
            raise AppError(429, "RATE_LIMITED", details={"retryAfterMs": int((q[0] + window_seconds - now) * 1000)})
        q.append(now)
        if len(self._hits) > 50_000:
            for k in [k for k, v in self._hits.items() if not v][:10_000]:
                del self._hits[k]
