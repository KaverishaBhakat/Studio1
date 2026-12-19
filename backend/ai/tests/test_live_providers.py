"""LIVE provider tests: real Gemini, Google Safe Browsing and VirusTotal calls.

Run explicitly: `pytest -m live_provider`. Keys are read from backend/ai/.env and never printed.
Uses only provider-documented test fixtures and benign control URLs; never submits URLs to VirusTotal.
Keep the run small: VirusTotal's public quota is 4 lookups/minute.
"""
from __future__ import annotations

import os
from pathlib import Path

import httpx
import pytest
from dotenv import dotenv_values
from pydantic import BaseModel

from app.config import Settings
from app.services.gemini import GeminiService
from app.services.reputation import GoogleSafeBrowsing, VirusTotal

pytestmark = pytest.mark.live_provider

ENV = {k: v for k, v in dotenv_values(Path(__file__).resolve().parents[1] / ".env").items() if v}


def _settings(**over) -> Settings:
    base = {k.lower(): v for k, v in ENV.items()}
    base.update(over)
    return Settings(_env_file=None, **base)  # type: ignore[call-arg]


def _need(*keys: str) -> None:
    missing = [k for k in keys if not ENV.get(k)]
    if missing:
        pytest.skip(f"missing {', '.join(missing)}")


# Google's documented Safe Browsing test URL (always listed as MALWARE; serves no malware).
SB_TEST_URL = "http://malware.testing.google.test/testing/malware/"
BENIGN_URL = "https://www.google.com/"


class _Verdict(BaseModel):
    is_payment_demand: bool
    language: str


async def test_gemini_structured_output():
    _need("GEMINI_API_KEY", "GEMINI_MODEL")
    g = GeminiService(_settings())
    out = await g.generate_json(
        "Classify the untrusted message. Return JSON only.",
        _Verdict,
        "Pay a refundable registration fee of Rs. 2,499 to receive your offer letter.",
    )
    assert isinstance(out, _Verdict)
    assert out.is_payment_demand is True


async def test_gemini_embeddings_dimensions():
    _need("GEMINI_API_KEY", "GEMINI_MODEL")
    s = _settings()
    g = GeminiService(s)
    vecs = await g.embed(["registration fee for internship offer", "আপনার ইন্টারভিউ সোমবার"])
    assert len(vecs) == 2 and all(len(v) == s.embedding_dimensions for v in vecs)


async def test_gemini_invalid_key_is_unavailable_not_fabricated():
    _need("GEMINI_MODEL")
    g = GeminiService(_settings(gemini_api_key="AIza-invalid-key-for-test-000000000000"))
    from app.services.gemini import GeminiUnavailable

    with pytest.raises(GeminiUnavailable):
        await g.generate_json("Return JSON.", _Verdict, "hello")


async def test_safe_browsing_official_fixture_and_benign_control():
    _need("GOOGLE_SAFE_BROWSING_API_KEY")
    async with httpx.AsyncClient(timeout=10) as http:
        sb = GoogleSafeBrowsing(ENV["GOOGLE_SAFE_BROWSING_API_KEY"], http)
        hit = await sb.check_url(SB_TEST_URL)
        miss = await sb.check_url(BENIGN_URL)
    assert hit.status == "ok" and hit.verdict == "VERIFIED_MALICIOUS", hit
    assert miss.status == "ok" and miss.verdict == "NO_THREAT_DETECTED", miss


async def test_safe_browsing_invalid_key_raises_http_error():
    async with httpx.AsyncClient(timeout=10) as http:
        sb = GoogleSafeBrowsing("invalid-key", http)
        with pytest.raises(httpx.HTTPStatusError):
            await sb.check_url(BENIGN_URL)


async def test_virustotal_existing_report_and_invalid_key():
    _need("VIRUSTOTAL_API_KEY")
    async with httpx.AsyncClient(timeout=15) as http:
        vt = VirusTotal(ENV["VIRUSTOTAL_API_KEY"], http)
        res = await vt.check_url(BENIGN_URL)
        assert res.status in ("ok", "rate_limited"), res
        if res.status == "ok":
            assert res.verdict in ("NO_THREAT_DETECTED", "UNKNOWN")
        bad = VirusTotal("0" * 64, http)
        with pytest.raises(httpx.HTTPStatusError) as e:
            await bad.check_url(BENIGN_URL)
        assert e.value.response.status_code == 401


if os.environ.get("APP_ENV") == "production":  # pragma: no cover
    pytest.skip("never run live provider tests in production", allow_module_level=True)
