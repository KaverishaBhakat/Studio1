# NOXIS: End-to-End Test Report

**Run date:** 2026-12-19
**Stack under test:**
- Convex cloud dev deployment `content-schnauzer-933`
- NOXIS Core on `127.0.0.1:8000`
- NOXIS Web production build on `localhost:3001`
- NOXIS Shield built from source and loaded unpacked into Playwright's Chromium

**Command:** `NOXIS_CONVEX=cloud WEB_PORT=3001 scripts/test-all.sh` (exit 0). The browser suites were re-run after the final security-header change: 21/21 passed.

The same suites also passed earlier against a local Convex deployment.

Statuses are PASS, FAIL, BLOCKED or NOT RUN only. Every test used real services, synthetic accounts and reserved `.test` domains (or Google's official Safe Browsing fixture, never opened). No mocks or response stubs were used. The one exception is J10, which deliberately blocks the API host in a single page to simulate an outage.

## Summary

| Suite | Tests | Result |
|---|---|---|
| Convex / Web / Shield typechecks | 3 | PASS |
| Core unit tests (`pytest -m "not integration and not live_provider"`) | 108 (2 skipped by marker) | PASS |
| Secret scan (repo + bundles) | 1 | PASS |
| Core live integration + API journeys (`pytest -m integration`, real Convex) | 39 | PASS (4 min 9 s on cloud) |
| Live provider checks (`pytest -m live_provider`) | 6 | PASS earlier the same day (local run). NOT RUN in the final cloud pass, to save Gemini quota. |
| Browser journeys, NOXIS Web (`e2e/tests/web.spec.ts`) | 11 | PASS |
| Browser journeys, NOXIS Shield (`e2e/tests/extension.spec.ts`) | 10 | PASS |

**Totals.** 0 FAIL and 0 BLOCKED. One suite is NOT RUN in the final pass (live providers, by choice), and it passed earlier the same day.

## The 20 user journeys

| # | Journey | Covered by | Status |
|---|---|---|---|
| 1 | Sign up, onboarding, sign in, sign out; route guard; wrong password; open-redirect guard | J01 | PASS |
| 2 | Investigate suspicious recruitment text → live agents over the Convex subscription → evidence-backed report (scored 91.3 CRITICAL) | J02, `test_journey02_*` | PASS |
| 3 | Same with Gemini consent: 3 agents used Gemini, or unavailability is disclosed | J02b | PASS |
| 4 | Benign control is LOW / INCONCLUSIVE, and the report opened mid-scan refreshes itself | J03, `test_journey03_*` | PASS |
| 5 | History shows the user's own investigations; other users' scans are 404 | J04, journey API tests | PASS |
| 6 | NOXIS Veil redacts OTP and password; nothing persisted | J05, API Veil test | PASS |
| 7 | Identity: claimed bank versus look-alike sender | J06, API identity verdicts | PASS |
| 8 | Multilingual pattern search (Hindi, Bengali, paraphrase, unrelated control) | J07, vector-search API test | PASS |
| 9 | URL checks: Safe Browsing fixture, google.com, localhost, private IP, credentials, `javascript:`, `ftp:`, punycode | J07, URL API tests, S05 | PASS |
| 10 | NOXIS Nexus campaign list and graph (43 nodes, 339 edges locally) | J08, campaign API test | PASS |
| 11 | Recovery plan: create, tick and persist a step, export PDF (`%PDF`), resolve, delete; cross-user 404 | J09, incident lifecycle API test | PASS |
| 12 | Backend outage in the web app: offline shown, never "safe"; CORS rejects foreign origins | J10 | PASS |
| 13 | Extension install: MV3 worker, popup, backend reachable, no secrets in the bundle | S01 | PASS |
| 14 | Unpaired extension never reports "no threat" | S02 | PASS |
| 15 | Secure pairing popup → dashboard approval → PKCE exchange; token only in session storage | S03, pairing API tests | PASS |
| 16 | Forged pairing message ignored; wrong verifier, reused or unknown codes rejected | S04, pairing API tests | PASS |
| 17 | Manual block → real DNR redirect for the domain and subdomains → warning page → unblock | S06 | PASS |
| 18 | Automatic mode enforces only reviewed feed indicators; pending never ships; Smart does not auto-block | S07, threat-feed API test | PASS |
| 19 | Full Investigation from Shield opens the signed-in dashboard; the scan completes | S08 | PASS |
| 20 | Disconnect revokes server-side; backend outage keeps blocks working and checks "unknown"; recovery | S09, S10 | PASS |

## Supporting live API tests (39)

`backend/ai/tests/test_integration_live.py` and `test_journeys_live.py` cover:
- auth rejection
- scan lifecycle and ordered events
- callbacks for terminal scans rejected
- replay protection
- job completion when Convex cannot reach Core (`DISPATCH_FAILED` then completion on attempt 1, no re-run by the cron)
- extension sessions, refresh, revoke and scope limits
- the pairing lifecycle
- consistency across repeated scans
- query-string redaction
- reputation cache reuse
- Veil, identity, incidents with export, campaign graph
- the threat feed shipping approved indicators only

## Observations (not failures)

| Observation | Note |
|---|---|
| Gemini returned 429 during repeated runs | the affected agent was reported unavailable. J02 still scored MODERATE (42.4–57.3) rather than LOW. The J02 score threshold applies only when no agent was unavailable (see the bug log). |
| J02's deterministic-only score depends on the synthetic indicator | with the reviewed indicator matched it was 91.3 CRITICAL. Without it, the text alone sits near the MODERATE/HIGH boundary under policy 1.0. That is a policy observation (P2), not tuned. |
| Convex Auth sign-in limiter | the web suite signs in once and shares the session, as a real user would |
| Stale-job retry of a stuck scan | no longer reachable end to end, because Core self-starts jobs; untested live |

## How to reproduce

```bash
NOXIS_CONVEX=cloud WEB_PORT=3001 WEB_MODE=prod scripts/start-dev.sh
NOXIS_CONVEX=cloud WEB_PORT=3001 scripts/test-all.sh
LIVE_PROVIDERS=1 NOXIS_CONVEX=cloud WEB_PORT=3001 scripts/test-all.sh   # adds real provider checks (uses quota)
```

Playwright traces and screenshots for failures are written to `e2e/results/` (gitignored).
