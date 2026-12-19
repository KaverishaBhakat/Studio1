# FRAUDX backend readiness

Last verified: 2026-12-18, on macOS, Python 3.13.5, Convex 1.52 local deployment (anonymous mode), FastAPI running locally.

**Overall: NOT production-ready.** The core pipeline, security controls and data model are implemented and tested against a real (local) Convex deployment, but Gemini, a reputation provider, cloud deployment, the browser extension and multi-instance operation are not verified. See "Blocking production" at the end.

## Test evidence

| Suite | Command | Result | What is real vs mocked |
|---|---|---|---|
| Unit | `pytest -m "not integration"` | **100 passed** | Gemini, reputation providers and Convex are **mocked** (`tests/fakes.py`, `httpx.MockTransport`). Redaction, URL analysis, risk engine, signing, images/QR, PDF, workflow logic, HTTP layer are real. |
| Live integration | `pytest -m integration` | **12 passed** | **Real** local Convex (DB, auth, scheduler, storage, HTTP actions), real Convex Auth tokens, real signed calls both ways, real FastAPI server. Gemini and providers **not configured** (deterministic path). |
| Live provider | `pytest -m live_provider` | **0 run** | No provider keys available. |
| Convex typecheck | `npx tsc --noEmit -p convex` | pass | |
| Clean install | `pip install -r requirements.txt` into a fresh venv | pass | Production-mode smoke: `/health` 200, `/ready` ready, `/docs` 404, unauthenticated 401, security headers present. |
| Benchmark | `python -m scripts.benchmark` | config D measured; A/B/C BLOCKED | see BENCHMARK_RESULTS.md |
| Docker image | — | **not built** | no Docker daemon in this environment |

## Feature status

### IMPLEMENTED AND TESTED

| Feature | Evidence |
|---|---|
| Convex schema, indexes, owner-scoped public queries | live tests; cross-user access returns NOT_FOUND via FastAPI and direct Convex queries |
| Convex Auth username/password; JWT verification (ES256/JWKS/aud/iss) + `users:me` resolution | live: sign-up/sign-in, forged/missing tokens rejected |
| Roles (user/reviewer/admin); reviewer-only approvals | live: normal user gets 403 approving an indicator |
| Extension pairing, scoped tokens, refresh, revoke, expiry, tamper and scope-escalation rejection | unit + live |
| HMAC service signing, replay rejection, op allow-list (both directions) | unit + live (replay 409, bad signature 401, unknown op 404) |
| Privacy Gateway (en/hi/bn, native digits, OTP/card/Aadhaar/PAN/UPI/email/phone/keys/JWT) before persistence | unit; live: raw OTP absent from Convex scan, report and incident |
| Scan creation (JSON and multipart), async dispatch, ordered idempotent events, heartbeat | live |
| Late/stale write rejection; duplicate job delivery; dispatch failure + stale-job recovery (attempt 2) | unit + live (backend made unreachable, then recovered) |
| Image validation (type sniffing, size, pixels, bombs), EXIF stripping, local QR decoding (UPI payee redacted) | unit; live upload with `externalImage` consent |
| Image retention expiry | live (`cleanupRetention` with `asOf`) |
| LangGraph workflow: routing, parallel agents, agent crash containment, partial status, critic and bounded repair, grounding filter, prompt-injection resistance | unit (scripted fake Gemini) + live deterministic runs |
| Risk engine (weights, dedupe, coverage, INCONCLUSIVE, verified floor) and separate enforcement policy | unit + live |
| Domain/identity analysis (free mail, sender/link mismatch, homoglyph, lookalike) | unit + live |
| Exact-match pattern retrieval from Convex with sources | live |
| URL check endpoint: scheme rejection, SSRF-ineligible targets, parent-domain indicator match, BLOCK only from reviewed/verified evidence, 2 s budget | unit + live (12 ms locally) |
| Threat feed with versions, DNR conditions, pending never shipped, approve/revoke deltas | live |
| Campaign linking (≥2 signals, inferred until reviewed), official domains excluded, reviewer approval → campaign, redacted cross-user graph | unit + live (including legit-control false-positive check) |
| Incident response plans (en/hi/bn, bank-first after payment), redacted timeline, PDF export with defanged URLs and no links | unit + live |
| Scan deletion cascade (findings, events, image, campaign entity) | live |
| Error envelope without stack traces; body-size cap; rate limiting with `retryAfterMs` | unit + live |
| Production configuration (docs disabled, config validation, secrets must differ) | unit + smoke run |
| Deterministic-only benchmark baseline (config D) | measured, see BENCHMARK_RESULTS.md |

### IMPLEMENTED BUT NOT VERIFIED

| Feature | Why not verified | Files | How to verify |
|---|---|---|---|
| Scan retention deletion by cron (`retentionExpiresAt`) | only the image-expiry branch was triggered live; scan deletion uses the tested cascade | `convex/scans.ts` (`cleanupRetention`) | `npx convex run scans:cleanupRetention '{"asOf": <future ms>}'` on a disposable deployment |
| Other crons: indicator expiry, cache/nonce/session cleanup | not triggered in tests | `convex/threats.ts`, `convex/jobs.ts`, `convex/extension.ts`, `convex/crons.ts` | run each with `npx convex run` after creating expired rows |
| Convex-side rate limits (30 scans/h, 30 incidents/h, 20 extension sessions/h) | not exercised (would need 30+ full scans) | `convex/lib/rateLimit.ts` | script 31 scan creations for one user and expect 429 |
| Dockerfile | no Docker daemon | `ai/Dockerfile` | `docker build -f ai/Dockerfile backend/` then run and hit `/ready` |
| Render Blueprint | no Render account used | `render.yaml` | deploy per DEPLOYMENT.md §3 |

### PARTIALLY IMPLEMENTED

| Feature | What is missing | Why | Files | To complete |
|---|---|---|---|---|
| Horizontal scaling | nonce cache (Convex→FastAPI), rate limiter and job queue are in-process | kept infrastructure minimal for one instance | `ai/app/security/signing.py`, `security/rate_limit.py`, `services/jobs.py` | move nonces/limits to Convex tables (pattern already exists in `convex/lib/rateLimit.ts`, `replayNonces`); run one instance until then |
| Sign-in methods | only username/password; no password reset, no Google sign-in | email needs an email provider; Google needs OAuth credentials | `convex/auth.ts`, `convex/convex.config.ts` | DEPLOYMENT.md §2.3 |
| PII detection quality | small spaCy model; person names detected only in Latin script | memory/size limits on Render | `ai/app/services/redaction.py` | evaluate a larger or multilingual NER model if memory allows |
| Official-domain reference | 22 hand-compiled organisations, not verified against an authoritative registry | no authoritative source integrated | `datasets/official_domains.json` | verify each entry; add a review workflow |
| Detection recall without AI | deterministic baseline misses about a third of held-out scams (English recall 0.5) | lexicons are intentionally conservative | `ai/app/services/lexicon.py` | configure Gemini and measure C; extend lexicons using a *separate* tuning set, not the held-out set |
| Oversized chunked bodies | rejected as 400 rather than 413 | FastAPI wraps body-read errors | `ai/app/main.py` | acceptable; memory stays bounded |

### BLOCKED BY EXTERNAL CONFIGURATION

| Feature | Needs | Code status | How to verify |
|---|---|---|---|
| Gemini tactic analysis, AI synthesis, screenshot OCR/vision | `GEMINI_API_KEY` + `GEMINI_MODEL` | implemented; tested only with a scripted fake | set keys, run `pytest -m integration`, inspect `summarySource: ai_validated` and `agents[].usedAi` |
| Embeddings + Convex Vector Search retrieval | Gemini key, then `scripts.seed` to embed patterns | implemented (768-d index, verified filter); not run | `patterns.stats` shows `embedded: 49`; `PATTERNS_RETRIEVED` event shows `vector: ok` |
| Benchmark configs A, B, C (and the A/B/C comparison) | Gemini key (B also needs embeddings) | script implemented | `python -m scripts.benchmark` |
| Google Safe Browsing / VirusTotal live lookups | provider key and a licence that allows your use (see SECURITY.md) | implemented; tested with mocked HTTP | `REPUTATION_PROVIDER=… pytest -m live_provider` (add a test using the provider's official test URLs) |
| Cloud Convex deployment | Convex account | local deployment fully exercised | DEPLOYMENT.md §2 |
| Render deployment | Render account | clean-install + production smoke passed locally | DEPLOYMENT.md §3 |
| Google OAuth | Google OAuth client | not implemented in code (configuration-only per Convex Auth docs) | DEPLOYMENT.md §2.3 |

### NOT IMPLEMENTED

| Feature | Notes |
|---|---|
| WXT / MV3 browser extension | Backend contract, token flow and DNR-ready feed exist; see API_REFERENCE.md "Extension integration notes" |
| Next.js dashboard integration | Frontend lives elsewhere in the repo; backend exposes Convex queries and REST endpoints |
| Browser end-to-end tests | depend on the extension |
| Google Web Risk (commercial alternative to Safe Browsing Lookup) | required for commercial use of Google's lists |
| Load/performance testing, CI pipeline, dependency/container vulnerability scanning | |
| Live-provider test module | marker exists; no test can run without keys |

## Blocking production

1. Configure and measure Gemini (configs A/B/C); decide from measured results whether AI improves outcomes.
2. Choose a licensed reputation provider for the intended use; verify live.
3. Deploy Convex + Render; rerun the integration suite against the deployed stack.
4. Either keep a single FastAPI instance or move in-process state to Convex.
5. Build the extension and run browser tests; state MV3 limits in the UI.
6. Verify the official-domain reference; remove synthetic demo indicators.
7. Add CI (tests, typecheck, dependency scanning).
