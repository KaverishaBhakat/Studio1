# NOXIS: Bug Fix Log

Integration defects found and fixed during the 2026-12-19 readiness pass, in the order found. P0 = demo-breaking, P1 = wrong behaviour, P2 = degraded or cosmetic. Each fix was re-verified by the test named.

| # | P | Component | Defect | Fix | Verified by |
|---|---|---|---|---|---|
| 1 | P0 | Web | Authentication was a mock session (`lib/session.ts`) with no server verification | real Convex Auth sign-in, sign-up, refresh and sign-out (`lib/auth.ts`); route guard in `AppShell` | J01 |
| 2 | P0 | Convex | Cloud deployment `content-schnauzer-933` had no functions; the web app pointed at it could not sign in | pushed with the user's approval, env set, seeded | cloud `/ready`, cloud test run |
| 3 | P0 | Core ⇄ Convex | Cloud Convex dispatches jobs to `BACKEND_URL`, which can't reach a laptop, so scans stayed `queued` | Core also starts each job itself, deduplicated with Convex dispatch on (scanId, attempt) | `test_scan_completes_when_convex_cannot_reach_backend` |
| 4 | P0 | Core | `gemini-2.5-flash` retired for this key (404), so every AI agent failed | `GEMINI_MODEL=gemini-3.5-flash-lite` | live provider tests, J02b |
| 5 | P0 | Web | Most pages called endpoints with the wrong shapes (incident scenarios as free text → 422, pattern search `query` vs `text`, identity field names, report fields) | `lib/api.ts` rewritten against the real contract, pages updated | J02–J09 |
| 6 | P0 | Shield | Extension auth by pasting a raw token; mock fallback when the backend was unreachable | PKCE pairing flow; mock removed | S02, S03, S04 |
| 7 | P1 | Shield | Service-worker state lock held across network calls, so a nested lock could deadlock | network calls moved outside the lock | S01–S10 |
| 8 | P1 | Shield | "Safe" verdict shown when no provider flagged a URL, including when the provider was down | vocabulary changed to `no_threat_detected` / `unknown`; legacy values migrated | S02, S05, S10 |
| 9 | P1 | Shield | Warning page displayed reasons from its URL (the page is web-accessible, so the text was forgeable) | reason derived from extension state | S06 |
| 10 | P1 | Web | Investigation page polled a fake timeline | live Convex subscription with REST fallback (`lib/live.ts`) | J02 (`Live via Convex subscription`) |
| 11 | P1 | Core tests | Unit tests read real keys from `.env` and called live providers | `conftest.py` blanks provider keys | unit suite (108 pass) |
| 12 | P1 | Core | Transient Gemini `ServerError` dropped an agent, so J02 fell to a lower band | one bounded retry for 5xx / 429 only | unit tests `test_gemini_retries_*` |
| 13 | P1 | Web | Report page stuck on "not ready" when opened before the scan finished | auto-refresh until terminal | J03 (opens the report immediately) |
| 14 | P1 | Web | Recovery checklist ignored clicks until the server replied (no optimistic update) | optimistic toggle with rollback on error | J09 |
| 15 | P1 | Web | Per-tab `sessionStorage`: tabs opened by Shield (pairing, Full Investigation) demanded a new sign-in | `localStorage` with cross-tab sign-out sync | S03, S08 |
| 16 | P1 | Web | Incident checklist progress was not persisted | `incidents.completedSteps` in Convex plus PATCH support | J09 (reload keeps the tick) |
| 17 | P1 | Core | `/ready` reported ready when Convex was reachable but had no functions deployed | probes `users:me` and reports `convexFunctions` | health-check |
| 18 | P1 | Web | No frame protection; the pairing-approval page could be clickjacked | `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'` | header check |
| 19 | P2 | Web | History band filter offered `MEDIUM`, which the backend never returns | uses `MODERATE` | J04 |
| 20 | P2 | Core | User-visible strings still said FRAUDX (PDF, summaries, disclaimers, API title) | rebranded to NOXIS; internal header names unchanged | J09 PDF filename |
| 21 | P2 | Shield | Settings saved the URL on every keystroke | explicit Save | manual |
| 22 | P2 | Scripts | `start-dev.sh` background subshells held the caller's pipe open, so the script never returned | services `exec`'d with their own redirects; PIDs now the real processes | cloud start run |
| 23 | P2 | Scripts | Local `convex dev` rewrites `backend/.env.local` (cloud URLs replaced) | snapshot and restore in `start-dev.sh`; the file was restored from backup | hash check |
| 24 | P1 | Convex | My first self-start change registered `scans.jobPayload` in the job-callback route instead of the call route (`UNKNOWN_OP`) | moved to `OPS`, redeployed | cloud run |
| 25 | P0 | Core | Every cloud sign-in token was rejected (`INVALID_TOKEN`), which broke pairing and all `/v1/*` calls, whenever the backend ran in a shell without `SSL_CERT_FILE`. PyJWT fetches the JWKS with `urllib`, which on python.org macOS Python trusts no CAs. My test shell set the variable, so the cloud runs passed. | JWKS client uses certifi's CA bundle; JWKS load failures are logged distinctly; `certifi` pinned in requirements | backend started with `SSL_CERT_FILE` unset issued a pairing code (201) for a cloud account |
| 26 | P1 | Auth | Sign-up and sign-in were username + password only | sign-up takes full name, username, email and password (`auth:signUp`); sign-in accepts username or email (`auth:signIn`). Emails are unique and normalised, unknown accounts return the same error as wrong passwords, and the profile is editable in Settings. | `tests/test_auth_live.py` (5), J01 |
| 27 | P1 | Core | When Gemini failed inside an agent, the agent fell back to rules and the report said nothing | the report now lists "AI analysis was unavailable in the … agent (reason)" | `test_gemini_outage_is_disclosed_per_agent`, J02b |
| 28 | P1 | Core | `/ready` said "Gemini: configured" even when Google rejected the key, which hid a revoked key | cached (5 min) key probe; `/ready` reports `ok` / `invalid_key` / `error_*`; health-check explains the fix | health-check run |
| 29 | P2 | Web | Semantic-search outage shown only as a raw code (`embedding_unavailable:ClientError`) | readable notice: semantic search unavailable, exact matches only | J07 snapshot |
| 30 | P2 | E2E | Browser tests hard-coded `localhost:3001`, so they failed when the web app ran on :3000 | use the configured `E2E_WEB_URL` (default :3000) | S04, J01, J10 |
| 31 | P1 | Shield | Scanner and popup "Scan Website" only returned a reputation lookup ("Safe Browsing: not listed"), with no page analysis or AI | new server-side site inspector `POST /v1/url/deep-scan` and a scanner dashboard; text mode runs the full investigation inline | `test_site_inspector.py`, `test_deep_scan_live.py`, S05b, S05c |
| 32 | P1 | Core | `bank.in` / `fin.in` (RBI-restricted bank domains) missing from the bundled suffix list, so `sbi.bank.in` collapsed to `bank.in` and was treated as unofficial | registered as extra suffixes in `url_analysis.py` | `test_rbi_bank_domain_is_official` |
| 33 | P2 | Web / Core | Pairing code expired after 5 minutes, too short in practice | `PAIRING_TTL_SECONDS = 600` (10 min); countdown reads the server expiry | S03 |
| 34 | P2 | Core | Gemini failures were reported as a bare class name (`ClientError`) | readable reasons: `invalid_api_key`, `rate_limited`, `model_not_found` | deep-scan live output |

## Test changes (no test was removed or weakened to pass)

| Test | Change | Reason |
|---|---|---|
| `test_journey02_suspicious_recruitment_with_ai` | band must be MODERATE+ always; score ≥45 only when no AI agent was unavailable | Gemini 429s are an external quota condition. The safety property ("never LOW") stays unconditional. |
| `test_stale_job_recovered_with_second_attempt` → `test_scan_completes_when_convex_cannot_reach_backend` | asserts the job completes on attempt 1 despite `DISPATCH_FAILED`, and that the cron doesn't re-run a finished scan | behaviour changed by fix #3. Stale *retry* of a truly stuck job is no longer exercised end to end, because self-start prevents the stuck state. That path is still covered by Convex logic but untested live. |
