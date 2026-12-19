# NOXIS: Final Readiness Report

**Date:** 2026-12-19
**Verdict:** **READY WITH DOCUMENTED LIMITATIONS**

NOXIS Web, NOXIS Core and NOXIS Shield work together end to end against the real Convex cloud dev deployment (`content-schnauzer-933`). Every automated suite passed:
- 108 unit tests
- 39 live integration and API-journey tests
- 21 browser journeys, including the extension loaded in Chromium

The 20 user journeys all PASS (see [NOXIS_E2E_TEST_REPORT.md](NOXIS_E2E_TEST_REPORT.md)). That is enough for the hackathon demo.

The verdict is not an unqualified "ready" because:
1. nothing is deployed to production;
2. the free Gemini quota can drop AI agents under load (this is disclosed, never faked);
3. a few production-hardening items remain open (below).

This is not a claim of 100% readiness.

## Verification checklist

| Area | Item | Status | Evidence |
|---|---|---|---|
| Infrastructure | Convex cloud deployment has schema and functions | PASS | `/ready` → `convexFunctions: deployed` |
| | Convex env set (`INTERNAL_SIGNING_SECRET`, `BACKEND_URL`) | PASS | `convex env list` (names only) |
| | Knowledge base seeded (49 patterns + embeddings, 22 domains, labelled synthetic indicators) | PASS | seed output |
| | Core starts and is ready | PASS | `scripts/health-check.sh` |
| | Core ⇄ Convex signed calls with replay protection | PASS | integration suite |
| | Jobs run with cloud Convex + local Core | PASS | `test_scan_completes_when_convex_cannot_reach_backend` (cloud) |
| | CORS: explicit origins only | PASS | J10, health-check |
| | No secrets in repo or bundles; env files never committed | PASS | `secret-scan.py`, `git log` |
| | Scripts: setup, start, health, test, build | PASS (start, health, test, build run; setup syntax-checked; its steps were run by hand earlier) | this pass |
| AI & intelligence | LangGraph pipeline completes with Gemini | PASS | J02b (3 agents used Gemini) |
| | Gemini failure is disclosed, not faked | PASS | J02 degraded run, unit tests |
| | Deterministic risk engine; bands; "not a probability" disclaimer | PASS | J02, J03 |
| | Privacy redaction before storage and AI | PASS | J05, query redaction test |
| | Vector search multilingual (en/hi/bn) | PASS | J07, vector test |
| | Safe Browsing + VirusTotal (lookup only, quota-guarded) | PASS | provider tests (6/6, same day) |
| | Unavailable evidence never shown as safe | PASS | J10, S02, S10, quota tests |
| Frontend | Real authentication (Convex Auth); route guard | PASS | J01 |
| | Live investigation via Convex subscription | PASS | J02 annotation |
| | Report, history, Veil, identity, Intel, Nexus, Recovery wired to the real API | PASS | J02–J09 |
| | Production build | PASS | `next build` |
| | Clickjacking protection | PASS | response headers |
| Browser extension | MV3 build loads; no secrets | PASS | S01 |
| | Secure pairing (PKCE, single-use code) | PASS | S03, S04 |
| | DNR blocking (personal, feed) with a real redirect | PASS | S06, S07 |
| | Full Investigation opens the signed-in dashboard | PASS | S08 |
| | Revocation; offline behaviour; recovery | PASS | S09, S10 |
| Final | 20 user journeys | PASS | E2E report |
| | Docs and README | PASS | `docs/`, README |
| | Production deployment | NOT RUN | not authorised |

## Feature classification

| Feature | Classification | Notes |
|---|---|---|
| Sign up / sign in (Convex Auth) | Working | no password reset or MFA |
| Text / URL investigation with live agents | Working | Gemini quota is the main risk |
| Image / QR investigation | Working (API, unit-tested); not covered by browser E2E | upload validation verified in code and unit tests |
| Trust report and PDF export | Working | |
| NOXIS Veil (privacy) | Working | |
| Identity analysis | Working | curated domain list of 22 organisations |
| NOXIS Intel (patterns, URL check, feed) | Working | dataset is reviewed but small (49 patterns) |
| NOXIS Nexus (campaign graph) | Working | graph built from seeded demo links plus user scans |
| NOXIS Recovery (plans, checklist, export) | Working | Hindi/Bengali texts not professionally reviewed (stated in the UI) |
| NOXIS Shield: pairing, scan, block, feed, Full Investigation | Working | re-pair after browser restart |
| Reviewer approval of indicators and edges | Working (API); no reviewer UI | approval through API or Convex |
| Production hosting | Not deployed | see the deployment guide |

## Update (2026-12-19, afternoon)

- **Auth.** Sign-up now takes full name, username, email and password, and sign-in accepts username or email (5 live tests plus J01 pass).
- **Gemini key rejected.** The configured Gemini key is now rejected by Google (HTTP 401). Until it's replaced:
  - AI agents fall back to rules, and each report says so;
  - semantic pattern search is unavailable (exact matches still work);
  - 5 Gemini-dependent tests are BLOCKED.
- **Action:** replace `GEMINI_API_KEY` before the demo. `scripts/health-check.sh` now shows the key's real status.

## Open items, by priority

| P | Item | Owner action |
|---|---|---|
| P0 | Gemini API key rejected by Google (401) since the afternoon | create a new key, update `backend/ai/.env`, restart Core |
| P1 | Gemini free-tier 429s under load | use a paid key for the demo; don't run the suite right before |
| P1 | Production deployment not done | authorise, then follow [NOXIS_DEPLOYMENT_GUIDE.md](NOXIS_DEPLOYMENT_GUIDE.md) |
| P2 | Stale-job retry unreachable on cloud + laptop (Core must be public) | host Core; set `BACKEND_URL` |
| P2 | No script CSP on NOXIS Web; tokens in `localStorage` | nonce CSP via middleware before production |
| P2 | `backend/.env.local` duplicates all Core secrets | trim to the Convex pointer (template in `backend/.env.example`) |
| P2 | J02 fixture sits near the MODERATE/HIGH boundary without the reviewed indicator | policy review; deliberately not tuned for the test |
| P3 | Non-commercial provider licences (Safe Browsing Lookup, VirusTotal public) | switch before commercial use |

## Changes made in this pass that you should know about

- **Cloud deployment updated.** With your approval, the Convex functions were pushed to `content-schnauzer-933` (twice: the second push fixed an op registration). The deployment env was set and the database seeded with reviewed and labelled synthetic data.
- **`backend/.env.local`.** The Convex CLI added `CONVEX_DEPLOYMENT=dev:content-schnauzer-933`, which is kept because it matches the cloud target. An earlier local `convex dev` run had rewritten its URLs to localhost; they were restored from a backup.
- **Sign-in storage.** Web auth tokens moved from `sessionStorage` to `localStorage`, so existing browser sessions sign in again once.
- **Job start.** NOXIS Core now starts every job itself as well as via Convex dispatch.
- **Bug log.** The full list of fixes is in [NOXIS_BUG_FIX_LOG.md](NOXIS_BUG_FIX_LOG.md).
