# NOXIS: Environment Guide

Every variable each component reads, where it lives, and who may see it. Templates hold placeholders only: `backend/ai/.env.example`, `backend/.env.example`, `frontend/.env.example`, `extension/.env.example`. All real env files are gitignored, and none has ever been committed (checked with `git log --all`).

## Where secrets may live

| Secret | Allowed locations | Never in |
|---|---|---|
| `INTERNAL_SIGNING_SECRET` | `backend/ai/.env`, the Convex deployment env | frontend, extension, logs |
| `EXTENSION_TOKEN_SECRET` | `backend/ai/.env` only | Convex, frontend, extension |
| `GEMINI_API_KEY`, `GOOGLE_SAFE_BROWSING_API_KEY`, `VIRUSTOTAL_API_KEY` | `backend/ai/.env` only | anywhere else |
| Convex Auth signing keys | managed inside the Convex deployment by `@convex-dev/auth` | any file |

`scripts/secret-scan.py` checks that the value of every sensitive variable appears only in its own env file. It scans tracked files, untracked non-ignored files, `frontend/.next/static` and `extension/dist`. Last run: no findings across 315 files.

> **Recommendation:** `backend/.env.local` currently repeats all of NOXIS Core's secrets. The Convex CLI only needs `CONVEX_DEPLOYMENT`, `CONVEX_URL` and `CONVEX_SITE_URL` (see `backend/.env.example`). Removing the duplicates halves the number of files holding live keys. I did not edit this file.

## NOXIS Core: `backend/ai/.env`

| Variable | Required | Default | Notes |
|---|---|---|---|
| `CONVEX_URL`, `CONVEX_SITE_URL` | yes | none | `https://<name>.convex.cloud` / `.convex.site`, or `http://127.0.0.1:3210/3211` locally. `start-dev.sh` overrides these per mode. |
| `INTERNAL_SIGNING_SECRET` | yes (≥32 chars) | none | must equal the Convex deployment's value. `start-dev.sh` syncs it for local Convex via stdin. |
| `EXTENSION_TOKEN_SECRET` | yes (≥32 chars) | none | signs `fxe1.*` extension tokens |
| `GEMINI_API_KEY` | recommended | empty | without it, analysis is deterministic only and reports say so |
| `GEMINI_MODEL` | with key | empty | `gemini-3.5-flash-lite` (the `gemini-2.5-*` models return 404 for this key) |
| `GEMINI_EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` | | `gemini-embedding-001`, `768` | changing either requires re-running the seed |
| `REPUTATION_PROVIDER` | recommended | empty | `google_safe_browsing` or `virustotal` |
| `REPUTATION_SECONDARY_PROVIDER` | optional | empty | `virustotal`: used only for full investigations, never per navigation |
| `VIRUSTOTAL_REQUESTS_PER_MINUTE` / `_PER_DAY` | | `4` / `500` | local quota guard (public API limits); when exhausted the result is `rate_limited`, never safe |
| `ALLOWED_ORIGINS` | yes for browsers | empty | comma-separated exact origins; no wildcard (credentialed CORS) |
| `FRONTEND_URL`, `BACKEND_URL` | | localhost | used in links and the readiness output |
| `URL_CHECK_TIMEOUT_SECONDS` | | `2.0` | quick-check budget |
| `MAX_UPLOAD_SIZE_MB`, `MAX_IMAGE_PIXELS` | | `5`, `25e6` | upload limits |
| `MAX_CONCURRENT_JOBS`, `AGENT_TIMEOUT_SECONDS` | | `4`, `30` | backlog limit is 4 × concurrency |
| `RISK_POLICY_VERSION`, `MIN_EVIDENCE_COVERAGE` | | `1.0`, `0.5` | below the minimum coverage the band is `INCONCLUSIVE` |
| `RAW_UPLOAD_RETENTION_HOURS`, `SCAN_RETENTION_DAYS` | | `24`, `30` | enforced by Convex crons |

## Convex deployment env (`npx convex env set`)

| Variable | Value |
|---|---|
| `INTERNAL_SIGNING_SECRET` | same as Core. Set via stdin: `… \| npx convex env set INTERNAL_SIGNING_SECRET` |
| `BACKEND_URL` | public URL of NOXIS Core. On `content-schnauzer-933` it is `http://127.0.0.1:8000`, which the cloud cannot reach; Core's self-start covers this (see the connectivity matrix). |

Both are declared required in `convex/convex.config.ts`, so a push fails until they are set.

## NOXIS Web: `frontend/.env.local`

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | the same deployment Core uses. Public by design (client SDK). |
| `NEXT_PUBLIC_API_BASE_URL` | NOXIS Core base URL |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_NAME` | display only |

`NEXT_PUBLIC_*` values are compiled into the bundle, so never put a secret in one.

## NOXIS Shield: `extension/.env.local` (build time)

| Variable | Notes |
|---|---|
| `VITE_API_BASE_URL` | default Core URL (user-editable in Settings; https required except localhost) |
| `VITE_DASHBOARD_URL` | origin allowed to deliver pairing codes; must match where NOXIS Web runs |
| `VITE_URL_CHECK_TIMEOUT_MS`, `VITE_THREAT_FEED_SYNC_MINUTES` | `2000`, `30` |

The extension bundle contains no secret. It authenticates only with short-lived tokens obtained through pairing.

## Script switches

| Variable | Used by | Meaning |
|---|---|---|
| `NOXIS_CONVEX=local\|cloud` | all scripts | local anonymous deployment (default) or the one in `backend/.env.local` |
| `WEB_PORT`, `API_PORT` | all scripts | defaults `3000`, `8000` |
| `WEB_MODE=dev\|prod` | start-dev | `next dev` or `next build && next start` |
| `LIVE_PROVIDERS=1` | test-all | also run the real Gemini / Safe Browsing / VirusTotal checks (uses quota) |
| `E2E=0` | test-all | skip the Playwright suites |

Note: `npx convex dev` in local mode rewrites `backend/.env.local` to point at the local deployment. `start-dev.sh` snapshots the file and restores it afterwards.
