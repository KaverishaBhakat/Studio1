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

## Re-run after the auth change (2026-12-19, afternoon, web :3000 / API :8000 / cloud Convex)

**Gemini key status:** Google now rejects the configured `GEMINI_API_KEY` ("API key not valid", HTTP 401 on every call). It worked in the morning run, and `backend/ai/.env` is unchanged, so the key was most likely revoked or deleted on Google's side. Tests that need Gemini are BLOCKED until a new key is set. All other tests ran.

| Suite / test | Status | Note |
|---|---|---|
| Unit tests (now 109, incl. `test_gemini_outage_is_disclosed_per_agent`) | PASS | |
| New auth tests `test_auth_live.py` (sign-up with name/username/email, sign-in by username or email, duplicates, enumeration, profile email uniqueness) | PASS (5/5) | |
| Live integration + journeys | PASS 40, BLOCKED 4 | the 4 are `test_vector_search_retrieval` cases, which need Gemini embeddings |
| Extension S01–S10 | PASS (10/10) | after fixing a hard-coded `localhost:3001` in S04 |
| Web J01 (incl. sign-in by email), J02, J02b, J03–J06, J08–J10 | PASS | J02b passed through the new per-agent "AI analysis was unavailable" disclosure |
| Web J07 (multilingual semantic search) | BLOCKED | Gemini embeddings. The page now shows a readable "semantic search unavailable" notice. |

To unblock: create a new key in Google AI Studio, put it in `backend/ai/.env` as `GEMINI_API_KEY`, restart NOXIS Core, and check that `scripts/health-check.sh` shows `Gemini: ok`.

## Site scanner and pairing TTL (2026-12-19, evening, web :3000 / API :8000 / cloud Convex)

The Gemini key in `backend/ai/.env` was replaced during this pass; `/ready` now reports `gemini: ok`.

| Suite | Tests | Result |
|---|---|---|
| Core unit tests (`-m "not integration"`, includes the Gemini live-provider checks) | 148 (2 skipped by marker) | PASS |
| of which site inspector (`test_site_inspector.py`) | 33 | PASS |
| Deep-scan + auth live API tests (`test_deep_scan_live.py`, `test_auth_live.py`) | 9 | PASS |
| NOXIS Shield browser tests (`extension.spec.ts`, incl. new S05b, S05c) | 12 | PASS |
| Secret scan, web and Shield typechecks | 3 | PASS |

Real-site spot check with Gemini: onlinesbi.sbi (redirects to sbi.bank.in), github.com and paytm.com → LIKELY SAFE, with the AI agreeing at 0.90–0.95 confidence; Google's Safe Browsing test page → DANGEROUS (risk 95, AI agrees). The first pass (deterministic only) flagged SBI and GitHub as CAUTION from body brand mentions and safety-notice wording. That was fixed (bug log #31–32) and covered by regression tests, as was Gemini labelling SBI as "impersonating" itself on its own domain.

NOT RUN in this pass: web journeys (`web.spec.ts`) and the full integration suite. The only web change is one line of help text.
