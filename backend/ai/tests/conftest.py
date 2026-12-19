"""Unit-test configuration. Unit tests use fakes for Gemini, providers and Convex (clearly mocked)."""
from __future__ import annotations

import os

# Unit tests must never read the developer's .env or call real services.
for k in list(os.environ):
    if k.startswith(("GEMINI_", "GOOGLE_SAFE", "VIRUSTOTAL", "REPUTATION_")):
        del os.environ[k]
os.environ.setdefault("CONVEX_URL", "http://convex.invalid")
os.environ.setdefault("CONVEX_SITE_URL", "http://convex-site.invalid")
os.environ.setdefault("INTERNAL_SIGNING_SECRET", "s" * 48)
os.environ.setdefault("EXTENSION_TOKEN_SECRET", "e" * 48)
os.environ["APP_ENV"] = "test"

import pytest  # noqa: E402

from app.config import Settings  # noqa: E402


@pytest.fixture
def settings() -> Settings:
    return Settings(_env_file=None)  # type: ignore[call-arg]
