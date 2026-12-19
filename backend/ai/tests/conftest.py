"""Unit-test configuration. Unit tests use fakes for Gemini, providers and Convex (clearly mocked)."""
from __future__ import annotations

import os

# Unit tests must never read the developer's .env or call real services.
for k in list(os.environ):
    if k.startswith(("GEMINI_", "GOOGLE_SAFE", "VIRUSTOTAL", "REPUTATION_")):
        del os.environ[k]
# Settings also reads backend/ai/.env; process env wins over the dotenv file, so blank the
# provider keys explicitly. Without this, "mocked" unit tests silently called live providers.
for k in ("GEMINI_API_KEY", "GEMINI_MODEL", "GOOGLE_SAFE_BROWSING_API_KEY", "VIRUSTOTAL_API_KEY", "REPUTATION_PROVIDER", "REPUTATION_SECONDARY_PROVIDER"):
    os.environ[k] = ""
os.environ["CONVEX_URL"] = "http://convex.invalid"
os.environ["CONVEX_SITE_URL"] = "http://convex-site.invalid"
os.environ["INTERNAL_SIGNING_SECRET"] = "s" * 48
os.environ["EXTENSION_TOKEN_SECRET"] = "e" * 48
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


@pytest.fixture(autouse=True)
def _offline_site_inspection(request, monkeypatch):
    """Unit tests never fetch pages or query RDAP. Tests that need page content patch these again."""
    from app.services import site_inspector as _si
    _si._CACHE.clear()
    if request.node.get_closest_marker("integration") or request.node.get_closest_marker("live_provider"):
        return
    from app.services import safe_fetch, site_inspector

    async def offline_fetch(url):
        return safe_fetch.FetchResult(requested_url=url, error="connect_failed:offline unit test")

    async def offline_rdap(domain, timeout=6.0):
        return {"status": "unavailable", "reason": "offline_unit_test"}

    monkeypatch.setattr(site_inspector, "fetch_page", offline_fetch)
    monkeypatch.setattr(site_inspector, "rdap_lookup", offline_rdap)
