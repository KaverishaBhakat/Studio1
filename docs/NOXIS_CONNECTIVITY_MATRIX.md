# NOXIS: Connectivity Matrix

How the three products talk to each other and to external services, and how each link was verified. Every "verified" entry below was exercised by a test that ran against real services (no mocks). Test names are in [NOXIS_E2E_TEST_REPORT.md](NOXIS_E2E_TEST_REPORT.md).

## Components

| Component | Code | Runs on (local dev) |
|---|---|---|
| NOXIS Web | `frontend/` (Next.js 16, React 19) | `http://localhost:3000` (or `WEB_PORT`) |
| NOXIS Core API | `backend/ai/` (FastAPI + LangGraph) | `http://127.0.0.1:8000` |
| NOXIS Core data | `backend/convex/` (Convex + Convex Auth) | cloud `content-schnauzer-933`, or a local anonymous deployment on `:3210/:3211` |
| NOXIS Shield | `extension/` (Chrome MV3) | loaded unpacked from `extension/dist` |

## Links

| From → To | Transport | Auth | Purpose | Verified by |
|---|---|---|---|---|
| Web → Convex | HTTPS `POST /api/mutation` | none (sign-in) → Convex Auth tokens | sign up, sign in, refresh, sign out | J01 (web E2E) |
| Web → Convex | WebSocket (`convex/browser`) | Convex Auth JWT via `setAuth` | live scan status, events and findings (`scans:get/events/findings`) | J02 annotation `Live via Convex subscription` |
| Web → Convex | HTTPS query/mutation | Convex Auth JWT | `users:me`, `users:updateProfile`, `incidents:mine`, `extension:mySessions` | J01, J04, J09, protection page |
| Web → Core | HTTPS JSON / multipart | `Authorization: Bearer <Convex JWT>` (verified server-side against Convex JWKS) | every `/v1/*` feature | J02–J10 |
| Web ⇄ Shield | `window.postMessage` (same origin) ↔ content script | PKCE challenge must match; origin must equal the configured dashboard | delivering the one-time pairing code | S03, S04 |
| Shield → Core | HTTPS JSON | extension token `fxe1.*` (15 min, scoped, device session) | `/v1/url/check`, `/v1/threat-feed`, `/v1/scans`, `/v1/extension/*` | S03, S05, S07–S10 |
| Shield → Chrome | `declarativeNetRequest` dynamic + session rules | n/a | blocking before the page loads | S06, S07, S10 |
| Core → Convex | HTTPS `POST {site}/internal/call` and `/internal/events` | HMAC-SHA256 over timestamp + nonce + body, replay-protected | all persistence, allow-listed operations only | every live test |
| Convex → Core | HTTPS `POST {BACKEND_URL}/internal/jobs` | same HMAC scheme | dispatching investigation jobs | `test_scan_completes_when_convex_cannot_reach_backend` |
| Core → Core (self-start) | in-process | n/a | starts the job right after creating the scan; deduplicated with Convex dispatch on (scanId, attempt) | same test, cloud run |
| Core → Gemini | HTTPS (google-genai) | API key (server only) | structured agent output, embeddings | live provider tests, J02b |
| Core → Google Safe Browsing v4 | HTTPS | API key (server only) | URL reputation (primary) | live provider tests, S05, J07 |
| Core → VirusTotal v3 | HTTPS (report lookup only, never submission) | API key (server only) | second opinion in deep checks, quota-limited 4/min, 500/day | live provider tests |

## Deployment topologies

| Topology | Works? | Notes |
|---|---|---|
| Local Convex + local Core + local Web | Yes (verified) | `scripts/start-dev.sh` (default `NOXIS_CONVEX=local`) |
| Cloud Convex (`content-schnauzer-933`) + local Core + local Web | Yes (verified 2026-12-19) | Convex cannot reach a laptop, so Convex's dispatch logs `DISPATCH_FAILED` and Core's self-start runs the job. The stale-job cron cannot re-run a job here if Core dies mid-scan; that scan fails after its retry. |
| Cloud Convex + hosted Core | Not deployed | Set Convex `BACKEND_URL` to the public Core URL. See [NOXIS_DEPLOYMENT_GUIDE.md](NOXIS_DEPLOYMENT_GUIDE.md). |

## Failure behaviour (all verified)

| Failure | What the user sees |
|---|---|
| Core unreachable from Web | "API: offline" in the header; feature calls show an error, never a safe verdict (J10) |
| Core unreachable from Shield | Personal blocks keep working (DNR is local); checks return "unknown", never "no threat" (S10) |
| Convex unreachable from Core | `/ready` reports `convex: error`; requests fail with 503 |
| Gemini rate-limited or down | The affected agent is marked unavailable, and the report's limitations say so. The deterministic score still runs, with lower coverage. |
| Safe Browsing / VirusTotal down or over quota | Reputation is `unavailable` / `rate_limited`, which is never treated as safe |
