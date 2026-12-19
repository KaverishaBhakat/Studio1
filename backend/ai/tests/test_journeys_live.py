"""LIVE user-journey tests for NOXIS (integration + live providers).

Real local Convex, real FastAPI, real Gemini / Google Safe Browsing / VirusTotal when configured.
All inputs are synthetic. Run: `pytest -m integration tests/test_journeys_live.py -v`.
"""
from __future__ import annotations

import time

import httpx
import pytest

from tests.test_integration_live import API, User, wait_terminal  # noqa: F401  (module skips if stack is down)

pytestmark = [pytest.mark.integration]

SUSPICIOUS = """Congratulations!

You have been selected for a remote software
engineering internship.

To receive your offer letter, pay a refundable
registration fee of Rs. 2,499 within 30 minutes.

Do not contact the company's official HR department.

Reply immediately to confirm your position."""

LEGIT = """Hello,

Your technical interview is scheduled for Monday
at 11 AM.

Please confirm your availability through our
official recruitment portal.

No payment is required.

Regards,
Recruitment Team"""

VEIL = """Your verification OTP is 123456.

Password: ExamplePassword123

API_KEY: TEST_SECRET_PLACEHOLDER

Please send these details immediately to
complete your account verification."""


@pytest.fixture(scope="module")
def carol():
    return User("carol")


@pytest.fixture(scope="module")
def dave():
    return User("dave")


def _scan(user: User, text: str, input_type: str = "recruitment", ai: bool = True) -> str:
    r = httpx.post(f"{API}/v1/scans", json={"inputType": input_type, "text": text,
                                             "consent": {"externalAi": ai, "externalImage": False, "reputationLookup": True}},
                   headers=user.h(), timeout=20)
    assert r.status_code == 202, r.text
    return r.json()["scanId"]


def _report(user: User, scan_id: str, timeout: float = 120) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        r = httpx.get(f"{API}/v1/scans/{scan_id}/report", headers=user.h(), timeout=10).json()
        if r.get("report") and r["status"] in ("completed", "partial", "failed"):
            return r
        time.sleep(1.5)
    raise AssertionError("report not ready in time")


def test_journey02_suspicious_recruitment_with_ai(carol):
    t0 = time.time()
    sid = _scan(carol, SUSPICIOUS)
    rep = _report(carol, sid)
    report = rep["report"]
    elapsed = time.time() - t0
    groups = {f["evidenceGroup"] for f in report["findings"]}
    types = {f["indicatorType"] for f in report["findings"]}
    # Bands: LOW <30, MODERATE <60, HIGH <80, CRITICAL. Policy 1.0 places this fixture around the
    # MODERATE/HIGH boundary depending on which AI agents succeed; it must never be LOW/INCONCLUSIVE.
    assert report["risk"]["band"] in ("MODERATE", "HIGH", "CRITICAL"), report["risk"]
    unavailable = [l for l in report.get("limitations", []) if "agent was unavailable" in l or "failed validation" in l or "AI analysis was unavailable" in l]
    if not unavailable:
        # Full AI coverage: the fixture should land in upper MODERATE or above.
        assert report["risk"]["score"] >= 45, report["risk"]
    else:
        print(f"\nJ02 degraded: {len(unavailable)} agent(s) unavailable (e.g. provider 429); score {report['risk']['score']}")
    assert "financial" in " ".join(groups) or any("fee" in t or "payment" in t for t in types), types
    assert any("urgen" in t or "deadline" in t or "time" in t for t in types), types
    # Every evidence reference resolves to a finding; no external evidence is invented.
    ids = {f["findingId"] for f in report["findings"]}
    assert all(e in ids for f in report["findings"] for e in f.get("evidenceIds", []))
    assert report["relatedPatterns"], "semantic/exact retrieval should find the reviewed job-fee patterns"
    used_ai = [a for a in report["agents"] if a.get("usedAi")]
    print(f"\nJ02 scan={sid} band={report['risk']['band']} score={report['risk']['score']} "
          f"patterns={[(p['patternKey'], p['matchType']) for p in report['relatedPatterns'][:3]]} "
          f"aiAgents={[a['agent'] for a in used_ai]} summarySource={report['classification']['summarySource']} t={elapsed:.1f}s")
    # events persisted in order
    ev = httpx.get(f"{API}/v1/scans/{sid}/events", headers=carol.h()).json()
    seqs = [e["seq"] for e in ev]
    assert seqs == sorted(seqs) and len(seqs) == len(set(seqs))
    assert {"AGENT_STARTED", "RISK_CALCULATED", "PATTERNS_RETRIEVED"} <= {e["type"] for e in ev}


def test_journey03_legitimate_control_is_not_high(carol):
    sid = _scan(carol, LEGIT)
    report = _report(carol, sid)["report"]
    types = {f["indicatorType"] for f in report["findings"]}
    print(f"\nJ03 scan={sid} band={report['risk']['band']} score={report['risk']['score']} findings={sorted(types)}")
    assert report["risk"]["band"] in ("LOW", "INCONCLUSIVE"), report["risk"]
    assert report["risk"]["band"] not in ("HIGH", "CRITICAL")
    assert not any("fee" in t or "payment_demand" in t for t in types), types
    assert report["limitations"], "uncertainty must be communicated"


def test_journey_consistency_same_input_same_score(carol):
    a = _report(carol, _scan(carol, SUSPICIOUS, ai=False))["report"]["risk"]
    b = _report(carol, _scan(carol, SUSPICIOUS, ai=False))["report"]["risk"]
    assert (a["score"], a["band"]) == (b["score"], b["band"])


@pytest.mark.parametrize("text,expect_hit", [
    ("Pay the registration fee to get your internship offer letter", True),          # paraphrase
    ("ऑफर लेटर पाने के लिए 2499 रुपये रजिस्ट्रेशन फीस जमा करें", True),               # Hindi
    ("অফার লেটার পেতে রেজিস্ট্রেশন ফি ২৪৯৯ টাকা জমা দিন", True),                     # Bengali
    ("The library will be closed on Sunday for maintenance.", False),                  # unrelated
])
def test_vector_search_retrieval(carol, text, expect_hit):
    r = httpx.post(f"{API}/v1/patterns/search", json={"text": text, "limit": 5, "consent": {"externalAi": True}}, headers=carol.h(), timeout=30).json()
    assert r["vectorStatus"] == "ok", r
    top = r["vector"][0] if r["vector"] else None
    print(f"\nvector '{text[:30]}…' top={top and (top['patternKey'], round(top.get('similarity', 0), 3))}")
    for p in r["vector"]:
        assert p["source"]["kind"] != "unknown", "retrieved record must have real provenance"
    if expect_hit:
        assert top and top["category"] == "job_scam", r["vector"][:2]
    else:
        assert not top or top["category"] != "job_scam" or top.get("similarity", 0) < 0.75


@pytest.mark.parametrize("url,expected_status,expected_verdicts", [
    ("http://malware.testing.google.test/testing/malware/", 200, {"VERIFIED_MALICIOUS"}),   # official GSB fixture
    ("https://www.google.com/", 200, {"NO_THREAT_DETECTED", "UNKNOWN"}),
    ("http://localhost:8000/admin", 200, {"UNKNOWN"}),                                        # SSRF-ineligible
    ("http://192.168.1.10/router", 200, {"UNKNOWN"}),
    ("https://user:pass@example.com/", 200, {"UNKNOWN"}),
    ("javascript:alert(1)", 422, None),
    ("ftp://example.com/file", 422, None),
    ("https://xn--pple-43d.com/", 200, {"UNKNOWN", "NO_THREAT_DETECTED", "SUSPICIOUS"}),       # punycode
])
def test_url_checks(carol, url, expected_status, expected_verdicts):
    r = httpx.post(f"{API}/v1/url/check", json={"url": url, "requestId": f"j04-{abs(hash(url)) % 10**8}"}, headers=carol.h(), timeout=10)
    assert r.status_code == expected_status, r.text
    if expected_verdicts:
        body = r.json()
        print(f"\nurl {url} -> {body['verdict']} provider={body['providerStatus']} action={body['enforcement']['action']} {body['latencyMs']}ms")
        assert body["verdict"] in expected_verdicts
        if "?" in url:
            assert "?" not in (body["normalizedUrl"] or "")


def test_url_query_string_redacted(carol):
    r = httpx.post(f"{API}/v1/url/check", json={"url": "https://example.com/reset?token=SECRET123&email=a@b.c", "requestId": "j04-query-01"}, headers=carol.h(), timeout=10).json()
    assert "SECRET123" not in str(r) and "a@b.c" not in str(r)


def test_url_cache_reuse(carol):
    body = {"url": "https://www.wikipedia.org/", "requestId": "j04-cache-01"}
    first = httpx.post(f"{API}/v1/url/check", json=body, headers=carol.h(), timeout=10).json()
    time.sleep(1.0)
    second = httpx.post(f"{API}/v1/url/check", json={**body, "requestId": "j04-cache-02"}, headers=carol.h(), timeout=10).json()
    print(f"\ncache first={first['latencyMs']}ms second={second['latencyMs']}ms")
    assert first["verdict"] == second["verdict"]


def test_journey07_veil_never_persists_secrets(carol):
    a = httpx.post(f"{API}/v1/privacy/analyze", json={"text": VEIL}, headers=carol.h()).json()
    blob = str(a)
    assert "123456" not in blob and "ExamplePassword123" not in blob and "TEST_SECRET_PLACEHOLDER" not in blob
    print(f"\nveil types={a['detectedTypes']} count={a['redactedCount']} engine={a['engine']}")
    assert a["redactedCount"] >= 2
    red = httpx.post(f"{API}/v1/privacy/redact", json={"text": VEIL}, headers=carol.h()).json()["redactedText"]
    assert "123456" not in red and "ExamplePassword123" not in red
    sid = _scan(carol, VEIL, input_type="text", ai=False)
    rep = _report(carol, sid)
    scan = httpx.get(f"{API}/v1/scans/{sid}", headers=carol.h()).json()
    for secret in ("123456", "ExamplePassword123"):
        assert secret not in str(scan) and secret not in str(rep), f"{secret} persisted"
    print(f"veil-scan redactedInput={scan['redactedInput'][:120]!r}")


@pytest.mark.parametrize("payload,expected", [
    ({"claimedOrganization": "State Bank of India", "senderEmail": "alerts@sbi.co.in"}, "CONSISTENT"),
    ({"claimedOrganization": "State Bank of India", "senderEmail": "sbi.kyc.update@gmail.com"}, "MISMATCH_DETECTED"),
    ({"claimedOrganization": "State Bank of India", "links": ["https://sbi-kyc-update.example/login"]}, "MISMATCH_DETECTED"),
    ({"text": "Please pay the fee", "senderEmail": "hr@unknown-startup.example"}, "INSUFFICIENT_EVIDENCE"),
])
def test_journey08_identity(carol, payload, expected):
    r = httpx.post(f"{API}/v1/identity/analyze", json=payload, headers=carol.h()).json()
    print(f"\nidentity {payload} -> {r['status']}")
    assert r["status"] == expected, r


def test_journey11_incident_lifecycle_and_export(carol, dave):
    sid = _scan(carol, SUSPICIOUS, ai=False)
    _report(carol, sid)
    r = httpx.post(f"{API}/v1/incidents", json={"scanId": sid, "scenarios": ["payment_made", "otp_shared"], "language": "en",
                                                "timeline": [{"at": int(time.time() * 1000), "description": "Paid Rs 2499, OTP 551234 shared"}]},
                   headers=carol.h())
    assert r.status_code == 201, r.text
    iid, plan = r.json()["incidentId"], r.json()["plan"]
    contacts = {x["contact"] for x in plan["officialResources"]}
    assert "1930" in contacts and "cybercrime.gov.in" in contacts
    assert plan["officialResources"][0]["id"] == "bank_official", "bank first after payment"
    assert "551234" not in str(r.json())
    step = plan["immediateActions"][0]["id"]
    p = httpx.patch(f"{API}/v1/incidents/{iid}", json={"completedSteps": [step]}, headers=carol.h())
    assert p.status_code == 200 and p.json()["completedSteps"] == [step]
    again = httpx.get(f"{API}/v1/incidents/{iid}", headers=carol.h()).json()
    assert again["completedSteps"] == [step], "checklist completion must persist"
    pdf = httpx.post(f"{API}/v1/incidents/export", json={"incidentId": iid}, headers=carol.h(), timeout=30)
    assert pdf.status_code == 200 and pdf.content[:5] == b"%PDF-" and len(pdf.content) > 1000
    # Account isolation
    assert httpx.get(f"{API}/v1/incidents/{iid}", headers=dave.h()).status_code == 404
    assert httpx.patch(f"{API}/v1/incidents/{iid}", json={"status": "resolved"}, headers=dave.h()).status_code == 404
    assert httpx.post(f"{API}/v1/incidents/export", json={"incidentId": iid}, headers=dave.h()).status_code == 404
    assert httpx.delete(f"{API}/v1/incidents/{iid}", headers=dave.h()).status_code == 404
    assert httpx.get(f"{API}/v1/scans/{sid}/report", headers=dave.h()).status_code == 404
    assert httpx.delete(f"{API}/v1/scans/{sid}", headers=dave.h()).status_code == 404


def test_journey_campaign_graph(carol):
    camps = httpx.get(f"{API}/v1/campaigns", headers=carol.h()).json()
    assert camps, "seeded reviewed campaign should be listed"
    g = httpx.get(f"{API}/v1/campaigns/{camps[0]['campaignId']}/graph", headers=carol.h()).json()
    print(f"\ncampaign {camps[0]['name']} nodes={len(g['nodes'])} edges={len(g['edges'])} meta={g['metadata']}")
    assert g["nodes"] and {"exactMatches", "inferredMatches", "reviewedMatches"} <= set(g["metadata"])


def test_threat_feed_contains_only_approved(carol):
    f = httpx.get(f"{API}/v1/threat-feed?since=0", headers=carol.h()).json()
    targets = {i["target"] for i in f["add"]}
    assert "careers-tcs-offer.test" in targets and "parcel-indiapost.test" not in targets
    assert all(i["synthetic"] for i in f["add"] if i["target"].endswith(".test"))
