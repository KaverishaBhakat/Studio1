# NOXIS: Deployment Guide

**Current state (2026-12-19):** Nothing is deployed to production, and no public URLs exist.
- Convex dev deployment `content-schnauzer-933`: functions and seed data are live.
- NOXIS Core and NOXIS Web run locally.
- NOXIS Shield is loaded unpacked.

Production deployment needs explicit authorization. The steps below are prepared, not executed.

## 1. Local development (verified)

```bash
scripts/setup-dev.sh                  # deps, venv, env templates (never overwrites), required-var check
scripts/start-dev.sh --seed           # local Convex + Core + Web (:3000) + Shield build; seeds once
scripts/health-check.sh               # component status
scripts/test-all.sh                   # static, unit, live, Playwright journeys
scripts/start-dev.sh stop             # stops only what start-dev started
```

Against the cloud dev deployment instead of a local one:

```bash
NOXIS_CONVEX=cloud WEB_PORT=3001 scripts/start-dev.sh
```

`WEB_PORT=3001` is used here because `:3000` is often taken by an existing `next dev`. Next 16 allows one dev server per directory, so a second copy needs `WEB_MODE=prod`.

## 2. Convex

```bash
cd backend
npx convex dev --once                         # dev deployment named by CONVEX_DEPLOYMENT in .env.local
printf '%s' "<secret>" | npx convex env set INTERNAL_SIGNING_SECRET   # stdin keeps it out of history
printf '%s' "https://<core-host>" | npx convex env set BACKEND_URL
npx convex deploy                             # production (requires authorization)
```

Then seed from `backend/ai`:

```bash
CONVEX_URL=… CONVEX_SITE_URL=… .venv/bin/python -m scripts.seed
```

The seed is idempotent and only embeds patterns that are missing an embedding.

## 3. NOXIS Core (FastAPI)

`backend/ai/Dockerfile` (build context `backend/`) runs `uvicorn` as a non-root user.

```bash
cd backend && docker build -f ai/Dockerfile -t noxis-core .
```

Set these in the host's secret manager:
- `CONVEX_URL`, `CONVEX_SITE_URL`
- `INTERNAL_SIGNING_SECRET` (same value as Convex), `EXTENSION_TOKEN_SECRET`
- provider keys
- `ALLOWED_ORIGINS=https://<web-host>`
- `APP_ENV=production`

Health checks: `/health` (liveness) and `/ready` (readiness; requires Convex functions deployed).

Run **one** process per instance: the job runner deduplicates in memory. Scale with more instances only after moving deduplication into Convex.

Once Core has a public URL, set Convex `BACKEND_URL` to it. This restores Convex-side dispatch and stale-job retries (see the connectivity matrix).

## 4. NOXIS Web (Next.js)

Any Node host (Vercel or similar). Build-time env:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | `https://<deployment>.convex.cloud` |
| `NEXT_PUBLIC_API_BASE_URL` | `https://<core-host>` |
| `NEXT_PUBLIC_APP_URL` | `https://<web-host>` |

Then run `npm run build && npm start`. Security headers come from `next.config.ts`.

## 5. NOXIS Shield

```bash
cd extension
VITE_API_BASE_URL=https://<core-host> VITE_DASHBOARD_URL=https://<web-host> npm run build
```

Zip `extension/dist` for the Chrome Web Store. Before submitting:
- narrow `host_permissions` (currently `http://*/*`, `https://*/*`, needed for link checks and DNR redirects on any site)
- write the store privacy disclosure (URLs checked against the backend; history stays local)

## Pre-production checklist

- [ ] Explicit authorization to deploy
- [ ] Production Convex deployment, env set, seeded
- [ ] Core hosted; `BACKEND_URL` points to it; `ALLOWED_ORIGINS` = web origin only
- [ ] Commercial-licensed reputation provider (Web Risk), or VirusTotal disabled
- [ ] Paid Gemini quota
- [ ] Nonce-based script CSP on NOXIS Web
- [ ] Trim duplicated secrets from `backend/.env.local`
- [ ] Password reset / MFA decision
