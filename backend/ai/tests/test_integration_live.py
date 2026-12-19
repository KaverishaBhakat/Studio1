"""LIVE integration tests: real Convex (local deployment), real Convex Auth, real signed calls, real FastAPI.

Run with the local stack up (see DEPLOYMENT.md, "Local stack"):
    .venv/bin/python -m pytest -m integration tests/test_integration_live.py
Skipped automatically when the stack is not reachable. Gemini and the
reputation provider are whatever the running server is configured with.
"""
from __future__ import annotations

import json
import os
import secrets
import subprocess
import time
from pathlib import Path

import httpx
import pytest

pytestmark = pytest.mark.integration

def _cli_env() -> dict:
    """Convex CLI env: a cloud CONVEX_DEPLOYMENT (dev:...) is used as-is; otherwise the anonymous local one."""
    if os.environ.get("CONVEX_DEPLOYMENT", "").startswith(("dev:", "prod:", "preview:")):
        return {k: v for k, v in os.environ.items() if k != "CONVEX_AGENT_MODE"}
    return {**os.environ, "CONVEX_AGENT_MODE": "anonymous"}


API = os.environ.get("FRAUDX_IT_API", "http://127.0.0.1:8000")
CONVEX = os.environ.get("FRAUDX_IT_CONVEX_URL", "http://127.0.0.1:3210")
SITE = os.environ.get("FRAUDX_IT_SITE_URL", "http://127.0.0.1:3211")
BACKEND_DIR = Path(__file__).resolve().parents[2]


def _env_secret() -> str:
    for line in (BACKEND_DIR / "ai" / ".env").read_text().splitlines():
        if line.startswith("INTERNAL_SIGNING_SECRET="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError("INTERNAL_SIGNING_SECRET not in .env")


def _up() -> bool:
    try:
        return httpx.get(f"{API}/health", timeout=2).status_code == 200 and httpx.get(f"{CONVEX}/version", timeout=2).status_code == 200
    except httpx.HTTPError:
        return False


if not _up():
    pytest.skip("local FRAUDX stack not running", allow_module_level=True)

SECRET = _env_secret()
RUN = secrets.token_hex(3)


def convex_run(fn: str, args: dict) -> str:
    env = _cli_env()
    out = subprocess.run(["npx", "convex", "run", fn, json.dumps(args)], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr[-500:]
    return out.stdout


class User:
    def __init__(self, name: str):
        self.name = f"{name}_{RUN}"
        self.password = "correct-horse-battery-9"
        r = self._auth("signUpWithUsernamePassword")
        self.user_id = None
        me = httpx.post(f"{CONVEX}/api/query", json={"path": "users:me", "args": {}, "format": "json"}, headers={"authorization": f"Bearer {r}"}).json()
        self.user_id = me["value"]["userId"]

    def _auth(self, path: str) -> str:
        r = httpx.post(f"{CONVEX}/api/mutation", json={"path": f"auth:{path}", "args": {"username": self.name, "password": self.password}, "format": "json"}).json()
        assert r.get("status") == "success" and r["value"].get("tokens"), f"{path} failed: {r}"
        self._tok, self._exp = r["value"]["tokens"]["accessToken"], time.time() + 45
        return self._tok

    @property
    def token(self) -> str:
        # Access tokens live 60 s; reuse for 45 s, then sign in again.
        if time.time() < getattr(self, "_exp", 0):
            return self._tok
        return self._auth("signInWithUsernamePassword")

    def h(self) -> dict:
        return {"authorization": f"Bearer {self.token}"}


@pytest.fixture(scope="module")
def alice():
    return User("alice")


@pytest.fixture(scope="module")
def bob():
    return User("bob")


@pytest.fixture(scope="module")
def reviewer():
    u = User("rev")
    convex_run("users:setRoleInternal", {"userId": u.user_id, "role": "reviewer"})
    return u


def create_scan(user: User, text: str, input_type: str = "recruitment") -> str:
    r = httpx.post(f"{API}/v1/scans", json={"inputType": input_type, "text": text, "consent": {"externalAi": True}}, headers=user.h(), timeout=20)
    assert r.status_code == 202, r.text
    return r.json()["scanId"]


def wait_terminal(user: User, scan_id: str, timeout: float = 45) -> dict:
    end = time.time() + timeout
    h = user.h()
    while time.time() < end:
        r = httpx.get(f"{API}/v1/scans/{scan_id}", headers=h, timeout=10)
        if r.status_code == 401:
            h = user.h()
            continue
        s = r.json()
        if s["status"] in ("completed", "partial", "failed"):
            return s
        time.sleep(0.7)
    raise AssertionError("scan did not finish")


SCAM_A = ("Congratulations! You are shortlisted for a remote analyst job at TCS. Pay the refundable registration fee of Rs 2,999 "
          "within 24 hours to receive your offer letter. Upload documents at https://careers-tcs-offer.test/apply. OTP for portal: 662301")
SCAM_B = ("Hello from the TCS hiring desk. Your profile is selected. To release your joining kit, complete payment of the registration fee "
          "(Rs 3,499) on careers-tcs-offer.test today, otherwise the seat goes to someone else.")
LEGIT = ("Hi, your interview with the TCS recruitment team is tomorrow at 11 AM. Details are at https://www.tcs.com/careers. "
         "TCS never charges a fee at any stage.")


def test_auth_rejects_forged_and_missing_tokens():
    assert httpx.get(f"{API}/v1/scans").status_code == 401
    forged = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln"
    r = httpx.get(f"{API}/v1/scans", headers={"authorization": f"Bearer {forged}"})
    assert r.status_code == 401 and r.json()["error"]["code"] in ("INVALID_TOKEN", "UNAUTHENTICATED")


def test_full_lifecycle_redaction_and_report(alice):
    sid = create_scan(alice, SCAM_A)
    scan = wait_terminal(alice, sid)
    assert scan["status"] in ("completed", "partial")
    assert "662301" not in scan["redactedInput"] and "[OTP_REDACTED]" in scan["redactedInput"]
    h = alice.h()
    rep = httpx.get(f"{API}/v1/scans/{sid}/report", headers=h).json()["report"]
    assert rep["risk"]["band"] in ("MODERATE", "HIGH", "CRITICAL")
    assert rep["enforcement"]["action"] == "BLOCK"  # reviewed synthetic indicator for careers-tcs-offer.test
    assert any(p["patternKey"].startswith("job-fee") for p in rep["relatedPatterns"])
    assert "662301" not in json.dumps(rep)
    findings = httpx.get(f"{API}/v1/scans/{sid}/findings", headers=h).json()
    ids = {f["findingId"] for f in findings}
    assert all(set(f["evidenceIds"]) <= ids for f in rep["findings"])  # every reference resolves
    events = httpx.get(f"{API}/v1/scans/{sid}/events", headers=h).json()
    seqs = [e["seq"] for e in events]
    assert seqs == sorted(seqs) and len(set(e["eventKey"] for e in events)) == len(events)
    types = [e["type"] for e in events]
    assert types[0] == "SCAN_CREATED" and types[-1] in ("SCAN_COMPLETED", "SCAN_PARTIAL")


def test_cross_user_access_denied(alice, bob):
    sid = create_scan(alice, "Your parcel is held, pay Rs 25 redelivery fee at parcel-indiapost.test", "sms")
    for path in ("", "/report", "/findings", "/events"):
        r = httpx.get(f"{API}/v1/scans/{sid}{path}", headers=bob.h())
        assert r.status_code == 404, path
    # And directly against Convex public queries (dashboard path).
    r = httpx.post(f"{CONVEX}/api/query", json={"path": "scans:get", "args": {"scanId": sid}, "format": "json"}, headers=bob.h()).json()
    assert r["status"] == "error" and r["errorData"]["code"] == "NOT_FOUND"
    assert httpx.delete(f"{API}/v1/scans/{sid}", headers=bob.h()).status_code == 404


def _signed_post(path: str, payload: dict, headers: dict | None = None) -> tuple[httpx.Response, dict]:
    from app.security.signing import signed_headers
    body = json.dumps(payload)
    h = headers or signed_headers(SECRET, body)
    return httpx.post(f"{SITE}{path}", content=body, headers=h), h


def test_callback_replay_and_bad_signature_rejected(alice):
    sid = create_scan(alice, "hello, just checking in about tomorrow", "text")
    wait_terminal(alice, sid)
    payload = {"op": "scans.heartbeat", "args": {"scanId": sid, "attempt": 1}}
    r, h = _signed_post("/internal/events", payload)
    assert r.status_code == 200
    r2, _ = _signed_post("/internal/events", payload, h)
    assert r2.status_code == 409 and r2.json()["error"]["code"] == "REPLAYED_REQUEST"
    bad = dict(h, **{"x-fraudx-signature": "0" * 64, "x-fraudx-nonce": secrets.token_hex(16)})
    r3, _ = _signed_post("/internal/events", payload, bad)
    assert r3.status_code == 401
    # Ops outside the allowlist are refused even when signed.
    r4, _ = _signed_post("/internal/events", {"op": "scans.createForUser", "args": {}})
    assert r4.status_code == 404 and r4.json()["error"]["code"] == "UNKNOWN_OP"


def test_late_and_stale_writes_rejected(alice):
    sid = create_scan(alice, "Win a free iPhone, pay Rs 499 delivery today", "sms")
    wait_terminal(alice, sid)
    r, _ = _signed_post("/internal/events", {"op": "scans.recordEvent", "args": {"scanId": sid, "attempt": 1, "eventKey": "late:1", "type": "AGENT_STARTED"}})
    assert r.json()["result"] == {"accepted": False, "reason": "already_terminal"}
    r, _ = _signed_post("/internal/events", {"op": "scans.heartbeat", "args": {"scanId": sid, "attempt": 2}})
    assert r.json()["result"]["accepted"] is False


def test_scan_completes_when_convex_cannot_reach_backend(alice):
    """Cloud Convex + laptop API: Convex's dispatch fails, the API's own start runs the job once."""
    env = _cli_env()
    subprocess.run(["npx", "convex", "env", "set", "BACKEND_URL", "http://127.0.0.1:9"], cwd=BACKEND_DIR, env=env, check=True, capture_output=True, timeout=60)
    try:
        sid = create_scan(alice, "Urgent: your account will be blocked, share OTP now", "sms")
        scan = wait_terminal(alice, sid)
        time.sleep(2)
        events = [e["type"] for e in httpx.get(f"{API}/v1/scans/{sid}/events", headers=alice.h()).json()]
        assert "DISPATCH_FAILED" in events
    finally:
        subprocess.run(["npx", "convex", "env", "set", "BACKEND_URL", "http://127.0.0.1:8000"], cwd=BACKEND_DIR, env=env, check=True, capture_output=True, timeout=60)
    assert scan["attempt"] == 1 and scan["status"] in ("completed", "partial")
    # The stale-job cron must not re-run a finished scan.
    convex_run("scans:recoverStale", {"staleAfterMs": 0})
    again = httpx.get(f"{API}/v1/scans/{sid}", headers=alice.h()).json()
    assert again["attempt"] == 1 and again["status"] == scan["status"]


def test_url_check_and_extension_session_lifecycle(alice):
    s = httpx.post(f"{API}/v1/extension/session", json={"label": "it", "scopes": ["url:check", "feed:read"]}, headers=alice.h()).json()
    eh = {"authorization": f"Bearer {s['token']}"}
    r = httpx.post(f"{API}/v1/url/check", json={"url": "https://portal.careers-tcs-offer.test/login", "requestId": f"it{RUN}01"}, headers=eh).json()
    assert r["verdict"] == "VERIFIED_MALICIOUS" and r["enforcement"]["action"] == "BLOCK"
    assert any(e["kind"] == "reviewed_indicator" and e["synthetic"] for e in r["evidence"])
    assert r["latencyMs"] < 2000
    r = httpx.post(f"{API}/v1/url/check", json={"url": "http://192.168.0.1/", "requestId": f"it{RUN}02"}, headers=eh).json()
    assert r["providerStatus"] == "ineligible"
    feed = httpx.get(f"{API}/v1/threat-feed?since=0", headers=eh).json()
    targets = {a["target"] for a in feed["add"]}
    assert "careers-tcs-offer.test" in targets and "parcel-indiapost.test" not in targets  # pending never ships
    r = httpx.post(f"{API}/v1/extension/refresh", headers=eh)
    assert r.status_code == 200
    assert httpx.post(f"{API}/v1/extension/revoke", json={}, headers=eh).status_code == 204
    time.sleep(0.2)
    r = httpx.post(f"{API}/v1/url/check", json={"url": "https://x.test/", "requestId": f"it{RUN}03"}, headers={"authorization": f"Bearer {r.json()['token']}"})
    assert r.status_code == 401


def test_feed_review_approve_and_revoke(alice, reviewer):
    ind = f"fx-it-{RUN}"
    target = f"it-{RUN}.test"
    from app.security.signing import signed_headers  # noqa: F401
    r, _ = _signed_post("/internal/call", {"op": "threats.propose", "args": {"indicatorId": ind, "target": target, "scope": "domain", "verdict": "SUSPICIOUS",
                                                                           "source": "integration-test", "evidenceRefs": [], "expiresAt": int(time.time() * 1000) + 3600_000,
                                                                           "policyVersion": "1.0", "synthetic": True}})
    assert r.json()["result"]["reviewStatus"] == "pending"
    # Ordinary users cannot approve (feed poisoning guard).
    assert httpx.post(f"{API}/v1/review/indicators/{ind}", json={"decision": "approve"}, headers=alice.h()).status_code == 403
    s = httpx.post(f"{API}/v1/extension/session", json={"scopes": ["feed:read"]}, headers=alice.h()).json()
    eh = {"authorization": f"Bearer {s['token']}"}
    v0 = httpx.get(f"{API}/v1/threat-feed?since=0", headers=eh).json()["version"]
    assert httpx.post(f"{API}/v1/review/indicators/{ind}", json={"decision": "approve"}, headers=reviewer.h()).status_code == 200
    f1 = httpx.get(f"{API}/v1/threat-feed?since={v0}", headers=eh).json()
    assert [a["target"] for a in f1["add"]] == [target] and f1["version"] == v0 + 1
    assert httpx.post(f"{API}/v1/review/indicators/{ind}", json={"decision": "revoke"}, headers=reviewer.h()).status_code == 200
    f2 = httpx.get(f"{API}/v1/threat-feed?since={f1['version']}", headers=eh).json()
    assert [x["indicatorId"] for x in f2["revoke"]] == [ind] and not f2["add"]


def test_campaign_demo_and_false_positive_safeguard(alice, bob, reviewer):
    a = create_scan(alice, SCAM_A)
    b = create_scan(bob, SCAM_B)
    c = create_scan(alice, LEGIT)
    for user, sid in ((alice, a), (bob, b), (alice, c)):
        wait_terminal(user, sid)
    rep_b = httpx.get(f"{API}/v1/scans/{b}/report", headers=bob.h()).json()["report"]
    rep_c = httpx.get(f"{API}/v1/scans/{c}/report", headers=alice.h()).json()["report"]
    assert rep_b["candidateLinks"] >= 1
    assert rep_c["candidateLinks"] == 0 and rep_c["risk"]["band"] == "LOW"  # similar wording, official domain, no fee
    # Find the strong inferred link between the two scam reports and have a reviewer approve it.
    edges = json.loads(convex_run("campaigns:forScan", {"scanId": b}))["candidateLinks"]
    strong = [e for e in edges if e["strength"] == "strong"]
    assert strong and {"shared_domain", "shared_payment_demand"} <= set(strong[0]["signals"]) | {s.split(":")[0] for s in strong[0]["signals"]}
    r = httpx.post(f"{API}/v1/review/edges/{strong[0]['edgeId']}", json={"decision": "approve"}, headers=reviewer.h())
    assert r.status_code == 200
    camps = json.loads(convex_run("campaigns:forScan", {"scanId": b}))["campaigns"]
    assert camps
    g = httpx.get(f"{API}/v1/campaigns/{camps[0]['campaignId']}/graph", headers=alice.h()).json()
    labels = [n["data"]["label"] for n in g["nodes"]]
    assert "Your report" in labels and "Redacted report" in labels  # Bob's report is not exposed to Alice
    exposed = {n["data"]["scanId"] for n in g["nodes"] if n["data"].get("scanId")}
    mine = httpx.get(f"{API}/v1/scans?limit=100", headers=alice.h()).json()
    mine_ids = {x["scanId"] for x in (mine.get("page") or mine.get("items") or [])}
    assert a in exposed and exposed <= mine_ids and b not in exposed  # only the viewer's own scans are identified
    assert g["metadata"]["reviewedMatches"] >= 1 and len(g["nodes"]) <= 50


def test_incident_pdf_and_deletion(alice):
    sid = create_scan(alice, "मैं सीबीआई अधिकारी हूं, आप डिजिटल अरेस्ट में हैं। किसी को न बताएं और पैसे भेजें।", "text")
    wait_terminal(alice, sid)
    inc = httpx.post(f"{API}/v1/incidents", json={"scanId": sid, "scenarios": ["payment_made"], "language": "hi",
                                                   "timeline": [{"at": int(time.time() * 1000), "description": "Paid Rs 5000, OTP 991122 shared"}]}, headers=alice.h()).json()
    assert inc["plan"]["language"] == "hi" and inc["plan"]["officialResources"][0]["id"] == "bank_official"
    got = httpx.get(f"{API}/v1/incidents/{inc['incidentId']}", headers=alice.h()).json()
    assert "991122" not in json.dumps(got)
    pdf = httpx.post(f"{API}/v1/incidents/export", json={"incidentId": inc["incidentId"]}, headers=alice.h())
    assert pdf.headers["content-type"] == "application/pdf" and pdf.content.startswith(b"%PDF") and b"/URI" not in pdf.content
    assert httpx.delete(f"{API}/v1/incidents/{inc['incidentId']}", headers=alice.h()).status_code == 204
    assert httpx.delete(f"{API}/v1/scans/{sid}", headers=alice.h()).status_code == 204
    assert httpx.get(f"{API}/v1/scans/{sid}", headers=alice.h()).status_code == 404


def test_image_upload_with_consent_and_retention_expiry(alice):
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (120, 60), "white").save(buf, format="PNG")
    r = httpx.post(f"{API}/v1/scans", files={"file": ("s.png", buf.getvalue(), "image/png")},
                   data={"inputType": "screenshot", "text": "Pay Rs 99 to release your parcel", "consent": '{"externalImage": true}'},
                   headers=alice.h(), timeout=20)
    assert r.status_code == 202, r.text
    sid = r.json()["scanId"]
    assert wait_terminal(alice, sid)["hasImage"] is True
    convex_run("scans:cleanupRetention", {"asOf": int(time.time() * 1000) + 25 * 3600_000, "imagesOnly": True})
    assert httpx.get(f"{API}/v1/scans/{sid}", headers=alice.h()).json()["hasImage"] is False


def test_rate_limit_envelope(alice):
    h = alice.h()
    codes = [httpx.post(f"{API}/v1/privacy/redact", json={"text": "hi"}, headers=h).status_code for _ in range(61)]
    assert codes.count(429) >= 1
    r = httpx.post(f"{API}/v1/privacy/redact", json={"text": "hi"}, headers=h)
    assert r.status_code == 429 and r.json()["error"]["code"] == "RATE_LIMITED" and r.json()["error"]["details"]["retryAfterMs"] > 0


# ---------------------------------------------------------------- NOXIS: extension pairing (PKCE, one-time code)

def _pkce() -> tuple[str, str]:
    import base64
    import hashlib
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return verifier, challenge


def test_extension_pairing_full_lifecycle(alice, bob):
    verifier, challenge = _pkce()
    r = httpx.post(f"{API}/v1/extension/pairing", json={"codeChallenge": challenge, "label": "IT browser"}, headers=alice.h())
    assert r.status_code == 201, r.text
    code = r.json()["pairingCode"]
    assert len(code) == 9 and code[4] == "-"

    # wrong verifier is rejected and does not reveal which part failed
    bad = httpx.post(f"{API}/v1/extension/pair", json={"pairingCode": code, "codeVerifier": _pkce()[0]})
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "INVALID_PAIRING_CODE"

    ok = httpx.post(f"{API}/v1/extension/pair", json={"pairingCode": code.lower(), "codeVerifier": verifier})
    assert ok.status_code == 200, ok.text
    tok = ok.json()["token"]
    sid = ok.json()["sessionId"]
    assert tok.startswith("fxe1.") and set(ok.json()["scopes"]) == {"url:check", "feed:read", "scan:create"}

    # single use
    again = httpx.post(f"{API}/v1/extension/pair", json={"pairingCode": code, "codeVerifier": verifier})
    assert again.status_code == 400

    eh = {"authorization": f"Bearer {tok}"}
    assert httpx.post(f"{API}/v1/url/check", json={"url": "https://example.com/", "requestId": "pair-it-01"}, headers=eh, timeout=10).status_code == 200
    # extension tokens cannot use dashboard-only endpoints or mint pairing codes
    assert httpx.get(f"{API}/v1/campaigns", headers=eh).status_code == 403
    assert httpx.post(f"{API}/v1/extension/pairing", json={"codeChallenge": challenge}, headers=eh).status_code == 403

    # session is owned by alice: visible to alice, not to bob
    mine = httpx.post(f"{CONVEX}/api/query", json={"path": "extension:mySessions", "args": {}, "format": "json"}, headers=alice.h()).json()["value"]
    assert any(s["sessionId"] == sid for s in mine)
    theirs = httpx.post(f"{CONVEX}/api/query", json={"path": "extension:mySessions", "args": {}, "format": "json"}, headers=bob.h()).json()["value"]
    assert not any(s["sessionId"] == sid for s in theirs)
    # bob cannot revoke alice's device
    assert httpx.post(f"{API}/v1/extension/revoke", json={"sessionId": sid}, headers=bob.h()).status_code == 404

    # alice revokes from the dashboard -> extension token rejected
    assert httpx.post(f"{API}/v1/extension/revoke", json={"sessionId": sid}, headers=alice.h()).status_code == 204
    r = httpx.post(f"{API}/v1/url/check", json={"url": "https://example.com/", "requestId": "pair-it-02"}, headers=eh, timeout=10)
    assert r.status_code == 401 and r.json()["error"]["code"] == "SESSION_REVOKED"


def test_pairing_rejects_unknown_and_malformed_codes():
    v, _ = _pkce()
    assert httpx.post(f"{API}/v1/extension/pair", json={"pairingCode": "ABCD-EFGH", "codeVerifier": v}).status_code == 400
    assert httpx.post(f"{API}/v1/extension/pair", json={"pairingCode": "x", "codeVerifier": v}).status_code == 422
    assert httpx.post(f"{API}/v1/extension/pairing", json={"codeChallenge": "a" * 43}).status_code == 401
