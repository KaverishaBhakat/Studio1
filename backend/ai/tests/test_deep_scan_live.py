"""Live tests for POST /v1/url/deep-scan against a running NOXIS Core (synthetic account).

Targets are safe by design: example.com (reserved for documentation) and Google's own Safe Browsing
test page, which exists to be flagged and contains no malicious content.
"""
from __future__ import annotations

import os
import uuid

import httpx
import pytest

pytestmark = pytest.mark.integration

CONVEX = os.environ.get("FRAUDX_IT_CONVEX_URL", "http://127.0.0.1:3210")
API = os.environ.get("FRAUDX_IT_API", "http://127.0.0.1:8000")


@pytest.fixture(scope="module")
def token() -> str:
    tag = uuid.uuid4().hex[:8]
    r = httpx.post(f"{CONVEX}/api/mutation", json={"path": "auth:signUp", "format": "json", "args": {
        "name": "Deep Scan Synthetic", "username": f"deep_{tag}", "email": f"deep.{tag}@noxis-e2e.test", "password": "deep-Synthetic-Pass-2026"}}, timeout=30).json()
    assert r["status"] == "success", r
    return r["value"]["tokens"]["accessToken"]


def scan(token: str, url: str, fresh: bool = True) -> httpx.Response:
    return httpx.post(f"{API}/v1/url/deep-scan", json={"url": url, "fresh": fresh}, headers={"authorization": f"Bearer {token}"}, timeout=90)


def test_requires_auth():
    assert httpx.post(f"{API}/v1/url/deep-scan", json={"url": "example.com"}, timeout=10).status_code == 401


def test_example_com_full_report(token):
    r = scan(token, "example.com")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["domain"] == "example.com" and d["connection"]["status"] == "ok"
    assert d["connection"]["tls"]["valid"] is True
    assert d["page"]["title"] and d["evidenceCoverage"]["content"] is True
    assert d["verdict"] in ("likely_safe", "caution")  # never "dangerous"
    assert {c["id"] for c in d["categories"]} == {"reputation", "connection", "domain", "content", "forms", "technical", "ai"}
    if d["ai"]["status"] != "ok":
        assert any("AI analysis was unavailable" in l for l in d["limitations"])
    # cached on the second call
    assert scan(token, "https://example.com/", fresh=False).json()["cached"] is True


def test_safe_browsing_test_page_is_flagged(token):
    d = scan(token, "http://testsafebrowsing.appspot.com/s/phishing.html").json()
    if d["reputation"]["status"] != "ok":
        pytest.skip(f"reputation provider unavailable: {d['reputation']['status']}")
    assert d["reputation"]["verdict"] == "VERIFIED_MALICIOUS"
    assert d["verdict"] == "dangerous" and "Do not visit" in d["verdictText"]


def test_internal_targets_are_not_fetched(token):
    for u in ("http://127.0.0.1:8000/health", "http://169.254.169.254/latest/meta-data/"):
        r = scan(token, u)
        assert r.status_code in (200, 422), r.text
        if r.status_code == 200:
            d = r.json()
            assert d["page"] is None and d["connection"]["status"] in ("not_fetched", "blocked")
