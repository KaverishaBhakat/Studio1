"""Consistent error envelope: {"error": {"code", "message", "requestId"}}."""
from __future__ import annotations

from typing import Any


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str = "", details: dict[str, Any] | None = None) -> None:
        super().__init__(code)
        self.status = status
        self.code = code
        self.message = message or code.replace("_", " ").lower()
        self.details = details or {}


class UpstreamUnavailable(AppError):
    def __init__(self, service: str) -> None:
        super().__init__(503, "UPSTREAM_UNAVAILABLE", f"{service} is temporarily unavailable")
