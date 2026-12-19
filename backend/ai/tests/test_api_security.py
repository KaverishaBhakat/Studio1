"""HTTP API security tests. Convex and Convex Auth are MOCKED; signing and extension tokens are real."""
import io
import json
import time

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.security.auth import Principal
from app.security.signing import signed_headers
from app.utils.errors import AppError

SECRET = "s" * 48


class RecConvex:
    def __init__(self):
        self.calls = []
        self.sessions = {}
        self.indicators = []

    async def call(self, op, args=None, retries=2):
        self.calls.append((op, args))
        if op == "extension.checkSession":
            return self.sessions.get(args["sessionId"])
        if op == "extension.createSession":
            self.sessions[args["sessionId"]] = {"ownerId": args["userId"], "scopes": args["scopes"], "expiresAt": 9e15}
            return {"sessionId": args["sessionId"], "expiresAt": 9e15}
        if op == "extension.revokeForUser":
            self.sessions.pop(args["sessionId"], None)
            return None
        if op == "scans.createForUser":
            return "k" * 32
        if op == "threats.lookup":
            return [i for i in self.indicators if i["target"] in args["targets"]]
        if op == "threats.feed":
            return {"version": 3, "expiresAt": 1, "add": [{"indicatorId": "a", "target": "bad.test", "scope": "domain"}], "revoke": []}
        if op in ("threats.cacheGet",):
            return None
        if op == "scans.getForUser":
            raise AppError(404, "NOT_FOUND")
        return None

    async def event(self, op, args, retries=3):
        return {"accepted": True}

    async def upload_file(self, data, ctype):
        self.calls.append(("upload", len(data)))
        return "storage123"

    async def aclose(self):
        pass


@pytest.fixture
def client():
    from app.main import create_app
    app = create_app()
    with TestClient(app, raise_server_exceptions=False) as c:
        conv = RecConvex()
        app.state.convex = conv
        auth = app.state.authenticator
        auth._convex = conv

        async def fake_user(token):
            if token == "user-A":
                return Principal(user_id="userA", role="user", kind="user", token=token)
            if token == "user-B":
                return Principal(user_id="userB", role="user", kind="user", token=token)
            raise AppError(401, "INVALID_TOKEN")
        auth.user_from_convex_token = fake_user
        c.conv = conv
        c.authn = auth
        c.app_ = app
        yield c


def H(tok):
    return {"authorization": f"Bearer {tok}"}


def test_missing_and_invalid_auth(client):
    r = client.post("/v1/url/check", json={"url": "https://x.test", "requestId": "req12345"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHENTICATED"
    r = client.post("/v1/url/check", json={"url": "https://x.test", "requestId": "req12345"}, headers=H("forged"))
    assert r.status_code == 401 and "Traceback" not in r.text


def pair_extension(client, scopes):
    r = client.post("/v1/extension/session", json={"scopes": scopes}, headers=H("user-A"))
    assert r.status_code == 201
    return r.json()


def test_extension_token_scopes_and_revocation(client):
    s = pair_extension(client, ["url:check"])
    tok = s["token"]
    assert client.post("/v1/url/check", json={"url": "https://x.test", "requestId": "req12345"}, headers=H(tok)).status_code == 200
    r = client.get("/v1/threat-feed", headers=H(tok))
    assert r.status_code == 403 and r.json()["error"]["code"] == "INSUFFICIENT_SCOPE"
    r = client.post("/v1/privacy/redact", json={"text": "hi"}, headers=H(tok))
    assert r.status_code == 403 and r.json()["error"]["code"] == "USER_TOKEN_REQUIRED"
    # Revoke from the dashboard; the token stops working.
    assert client.post("/v1/extension/revoke", json={"sessionId": s["sessionId"]}, headers=H("user-A")).status_code == 204
    r = client.post("/v1/url/check", json={"url": "https://x.test", "requestId": "req12345"}, headers=H(tok))
    assert r.status_code == 401 and r.json()["error"]["code"] == "SESSION_REVOKED"


def test_extension_token_tamper_and_expiry(client):
    s = pair_extension(client, ["url:check", "feed:read"])
    head, payload, sig = s["token"].split(".")
    assert client.get("/v1/threat-feed", headers=H(f"{head}.{payload}.{'0' * 64}")).status_code == 401
    expired, _ = client.authn.issue_extension_token("userA", s["sessionId"], ["feed:read"], -1)
    r = client.get("/v1/threat-feed", headers=H(expired))
    assert r.json()["error"]["code"] == "TOKEN_EXPIRED"
    # Scope escalation attempt: token claims a scope the session lacks.
    sneaky, _ = client.authn.issue_extension_token("userA", s["sessionId"], ["scan:create"], 60)
    assert client.post("/v1/scans", json={"inputType": "text", "text": "hello"}, headers=H(sneaky)).status_code == 403


def test_feed_includes_dnr_conditions(client):
    s = pair_extension(client, ["feed:read"])
    r = client.get("/v1/threat-feed?since=0", headers=H(s["token"]))
    assert r.json()["add"][0]["dnrCondition"]["requestDomains"] == ["bad.test"]


def test_internal_jobs_require_signature_and_reject_replay(client):
    client.app_.state.runner.accept = lambda job: "accepted"
    job = {"job": {"scanId": "abc", "ownerId": "u", "attempt": 1, "status": "queued", "inputType": "text", "redactedInput": "x",
                   "language": "en", "consent": {}, "privacy": {}}}
    body = json.dumps(job)
    assert client.post("/internal/jobs", content=body).status_code == 401
    h = signed_headers(SECRET, body)
    assert client.post("/internal/jobs", content=body, headers=h).status_code == 202
    r = client.post("/internal/jobs", content=body, headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "REPLAYED_REQUEST"
    bad = json.dumps({"job": {**job["job"], "attempt": 7}})
    assert client.post("/internal/jobs", content=bad, headers=signed_headers(SECRET, bad)).status_code == 400


async def test_duplicate_job_delivery_is_idempotent(client):
    runner = client.app_.state.runner
    started = []
    runner._run = lambda job: started.append(job) or _noop()
    job = {"scanId": "abc", "attempt": 1}
    assert runner.accept(job) == "accepted"
    assert runner.accept(job) == "duplicate"


async def _noop():
    return None


def test_scan_creation_never_forwards_raw_secrets(client):
    r = client.post("/v1/scans", json={"inputType": "sms", "text": "Your OTP is 834221, card 4111 1111 1111 1111"}, headers=H("user-A"))
    assert r.status_code == 202
    op, args = next(c for c in client.conv.calls if c[0] == "scans.createForUser")
    assert args["userId"] == "userA"  # from the verified token, never from the body
    assert "834221" not in json.dumps(args) and "4111" not in json.dumps(args)
    assert set(args["privacy"]["detectedTypes"]) >= {"OTP", "CARD_NUMBER"}


def test_client_supplied_user_id_is_ignored(client):
    client.post("/v1/scans", json={"inputType": "text", "text": "hello there", "userId": "userB"}, headers=H("user-A"))
    op, args = [c for c in client.conv.calls if c[0] == "scans.createForUser"][-1]
    assert args["userId"] == "userA"


def test_upload_abuse(client):
    big = b"\xff\xd8\xff" + b"0" * (5 * 1024 * 1024 + 10)
    r = client.post("/v1/scans", files={"file": ("a.jpg", big, "image/jpeg")}, data={"inputType": "screenshot"}, headers=H("user-A"))
    assert r.status_code == 413
    r = client.post("/v1/scans", files={"file": ("a.gif", b"GIF89a" + b"0" * 50, "image/gif")}, data={"inputType": "screenshot"}, headers=H("user-A"))
    assert r.status_code == 415


def test_image_not_stored_without_consent(client):
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), "white").save(buf, format="PNG")
    # An image with nothing readable and no consent to analyse it is refused up front with a clear reason
    # (it used to be accepted and then fail as "invalid_input:empty_input").
    r = client.post("/v1/scans", files={"file": ("a.png", buf.getvalue(), "image/png")}, data={"inputType": "qr", "consent": "{}"}, headers=H("user-A"))
    assert r.status_code == 422 and r.json()["error"]["code"] == "QR_NOT_FOUND"
    # With accompanying text it is accepted, and the image is still neither uploaded nor referenced.
    r = client.post("/v1/scans", files={"file": ("a.png", buf.getvalue(), "image/png")},
                    data={"inputType": "screenshot", "consent": "{}", "text": "Got this screenshot with a payment request"}, headers=H("user-A"))
    assert r.status_code == 202
    assert not any(c[0] == "upload" for c in client.conv.calls)
    op, args = [c for c in client.conv.calls if c[0] == "scans.createForUser"][-1]
    assert "imageStorageId" not in args


def test_url_check_ssrf_and_reviewed_indicator(client):
    r = client.post("/v1/url/check", json={"url": "http://169.254.169.254/latest", "requestId": "req12345"}, headers=H("user-A"))
    assert r.json()["verdict"] == "UNKNOWN" and r.json()["providerStatus"] == "ineligible"
    assert client.post("/v1/url/check", json={"url": "javascript:alert(1)", "requestId": "req12345"}, headers=H("user-A")).status_code == 422
    client.conv.indicators = [{"indicatorId": "fx", "target": "bad.test", "scope": "domain", "verdict": "VERIFIED_MALICIOUS", "source": "fixture",
                               "synthetic": True, "createdAt": 1, "expiresAt": int(time.time() * 1000) + 10**6}]
    r = client.post("/v1/url/check", json={"url": "https://login.bad.test/x", "requestId": "req12345"}, headers=H("user-A")).json()
    assert r["verdict"] == "VERIFIED_MALICIOUS" and r["enforcement"]["action"] == "BLOCK"
    assert r["evidenceIds"] and all(e["evidenceId"] in r["evidenceIds"] for e in r["evidence"])
    assert r["latencyMs"] < 2000


def test_unknown_url_is_never_called_safe(client):
    r = client.post("/v1/url/check", json={"url": "https://plain-unknown-site.test/", "requestId": "req12345"}, headers=H("user-A")).json()
    assert r["verdict"] in ("UNKNOWN", "SUSPICIOUS")
    assert "safe" not in r["notice"].lower() or "not mean" in r["notice"].lower()


def test_cross_user_access_is_not_found(client):
    r = client.get("/v1/scans/abcdefghijklmnop", headers=H("user-B"))
    assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND"


def test_validation_errors_are_enveloped(client):
    r = client.post("/v1/url/check", json={"url": "x", "requestId": "bad id!"}, headers=H("user-A"))
    assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_REQUEST"
    assert "x-request-id" in r.headers and r.headers["x-content-type-options"] == "nosniff"


def test_privacy_preview_never_echoes_values(client):
    r = client.post("/v1/privacy/analyze", json={"text": "PAN ABCPE1234F otp 551234"}, headers=H("user-A")).json()
    assert "ABCPE1234F" not in json.dumps(r) and "551234" not in json.dumps(r)


def test_request_body_cap(client):
    huge = b"\x89PNG\r\n\x1a\n" + b"0" * (6 * 1024 * 1024)
    r = client.post("/v1/scans", files={"file": ("a.png", huge, "image/png")}, data={"inputType": "screenshot"}, headers=H("user-A"))
    assert r.status_code == 413
    assert "error" in r.json() and "Traceback" not in r.text
