"""Live tests for sign-up (name, username, email, password) and sign-in (username or email).

Runs against the Convex deployment in FRAUDX_IT_CONVEX_URL (default: local) with synthetic accounts.
"""
from __future__ import annotations

import os
import uuid

import httpx
import pytest

pytestmark = pytest.mark.integration

CONVEX = os.environ.get("FRAUDX_IT_CONVEX_URL", "http://127.0.0.1:3210")
API = os.environ.get("FRAUDX_IT_API", "http://127.0.0.1:8000")
PASSWORD = "auth-Synthetic-Pass-2026"


def call(kind: str, path: str, args: dict, token: str | None = None) -> dict:
    h = {"authorization": f"Bearer {token}"} if token else {}
    r = httpx.post(f"{CONVEX}/api/{kind}", json={"path": path, "args": args, "format": "json"}, headers=h, timeout=30).json()
    return r


def sign_up(name: str, username: str, email: str, password: str = PASSWORD) -> dict:
    r = call("mutation", "auth:signUp", {"name": name, "username": username, "email": email, "password": password})
    assert r["status"] == "success", r
    return r["value"]


def sign_in(identifier: str, password: str = PASSWORD) -> dict:
    r = call("mutation", "auth:signIn", {"identifier": identifier, "password": password})
    assert r["status"] == "success", r
    return r["value"]


@pytest.fixture()
def account():
    tag = uuid.uuid4().hex[:8]
    return {"name": "Asha  Verma ", "username": f"auth_{tag}", "email": f"Asha.{tag}@Example.test"}


def test_signup_stores_profile_and_signs_in(account):
    res = sign_up(**account)
    assert res["status"] == "complete"
    me = call("query", "users:me", {}, res["tokens"]["accessToken"])["value"]
    assert me["name"] == "Asha Verma"                      # trimmed, whitespace collapsed
    assert me["username"] == account["username"]
    assert me["email"] == account["email"].lower()          # normalised

    # The token from sign-up works on NOXIS Core.
    r = httpx.get(f"{API}/v1/scans?limit=1", headers={"authorization": f"Bearer {res['tokens']['accessToken']}"})
    assert r.status_code == 200, r.text


def test_signin_with_username_or_email(account):
    sign_up(**account)
    assert sign_in(account["username"])["status"] == "complete"
    assert sign_in(account["email"])["status"] == "complete"
    assert sign_in("  " + account["email"].upper() + " ")["status"] == "complete"  # case/space-insensitive email


def test_wrong_password_and_unknown_accounts_look_the_same(account):
    sign_up(**account)
    for ident in (account["username"], account["email"], f"nobody_{uuid.uuid4().hex[:6]}", f"nobody.{uuid.uuid4().hex[:6]}@example.test"):
        res = sign_in(ident, "wrong-password-123")
        assert res["status"] == "error" and res["userError"]["error"] == "INVALID_CREDENTIALS", (ident, res)


def test_signup_validation_and_duplicates(account):
    sign_up(**account)
    tag = uuid.uuid4().hex[:8]
    dup_email = call("mutation", "auth:signUp", {"name": "B", "username": f"auth_{tag}", "email": account["email"].upper(), "password": PASSWORD})["value"]
    assert dup_email["userError"]["error"] == "EMAIL_TAKEN"
    dup_user = call("mutation", "auth:signUp", {"name": "B", "username": account["username"], "email": f"b.{tag}@example.test", "password": PASSWORD})["value"]
    assert dup_user["userError"]["error"] == "USERNAME_TAKEN"
    bad_email = call("mutation", "auth:signUp", {"name": "B", "username": f"auth_{tag}x", "email": "not-an-email", "password": PASSWORD})["value"]
    assert bad_email["userError"]["error"] == "INVALID_EMAIL"
    no_name = call("mutation", "auth:signUp", {"name": "   ", "username": f"auth_{tag}y", "email": f"y.{tag}@example.test", "password": PASSWORD})["value"]
    assert no_name["userError"]["error"] == "INVALID_NAME"
    # A failed sign-up (here: username taken) must not leave the email claimed.
    ok = sign_up("C", f"auth_{tag}z", f"b.{tag}@example.test")
    assert ok["status"] == "complete"


def test_update_profile_email_uniqueness(account):
    a = sign_up(**account)
    tag = uuid.uuid4().hex[:8]
    b = sign_up("Other", f"auth_{tag}", f"other.{tag}@example.test")
    tok_b = b["tokens"]["accessToken"]
    r = call("mutation", "users:updateProfile", {"email": account["email"]}, tok_b)
    assert r["status"] == "error" and r.get("errorData", {}).get("code") == "EMAIL_TAKEN", r
    r = call("mutation", "users:updateProfile", {"name": "Renamed", "email": f"new.{tag}@example.test"}, tok_b)
    assert r["status"] == "success", r
    assert sign_in(f"new.{tag}@example.test")["status"] == "complete"
    assert a["status"] == "complete"
