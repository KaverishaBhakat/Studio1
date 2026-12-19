# NOXIS: Convex Audit

Convex is NOXIS's only database. No other datastore was introduced.

## Deployments

| Deployment | State (2026-12-19) |
|---|---|
| Cloud dev `content-schnauzer-933` (team `saikat-bera`, project `studio1`) | Schema and functions pushed on 2026-12-19 with the user's approval, and redeployed once after a fix. Env `INTERNAL_SIGNING_SECRET` and `BACKEND_URL` set. Seeded with synthetic and reviewed data. `/ready` reports `convexFunctions: deployed`. |
| Local anonymous (`anonymous:anonymous-agent`, `:3210/:3211`) | Used for development and the first test passes. Same code. |
| Production | none. Nothing has been deployed to production. |

Before this push the cloud deployment had no functions (`Could not find public function for 'users:me'`). The user's own dev server on `:3000`, which points at the cloud, could not sign anyone in until then.

## Schema (`convex/schema.ts`)

Tables: `users`, `scans`, `findings`, `events`, `scamPatterns`, `sources`, `officialDomains`, `entities`, `edges`, `campaigns`, `reports`, `reviews`, `threatIndicators`, `threatFeedVersions`, `reputationCache`, `incidents`, `deviceSessions`, `pairingCodes`, `replayNonces`, `rateLimits`, plus the Convex Auth component tables.

Added during integration:
- `pairingCodes` (`codeHash`, `ownerId`, `codeChallenge`, `expiresAt`, `usedAt`, `failedAttempts`; indexes `by_codeHash`, `by_expiry`)
- `incidents.completedSteps` (optional string array: deduplicated, at most 100 items, each at most 120 characters)

Vector index: `scamPatterns.by_embedding`, 768 dimensions (`gemini-embedding-001`), filter fields `verified` and `category`.

## Access model

- **Public functions** (callable from the browser with a Convex Auth JWT): `users:me`, `users:updateProfile`, `scans:get/events/findings` (owner only, used for live subscriptions), `incidents:mine`, `extension:mySessions`, and the auth endpoints. Each resolves the caller from `ctx.auth`, never from arguments.
- **Internal functions** are reachable only through the signed HTTP routes `/internal/call` (`OPS`) and `/internal/events` (`EVENT_OPS`), which verify HMAC, timestamp and nonce, and run only allow-listed operations. Every `…ForUser` function takes the `userId` that FastAPI derived from a verified JWT.
- **Rate limits** are stored in Convex (`rateLimits`), so they survive restarts: pairing-code creation 20/h per user, scan creation, incident creation. Convex Auth adds its own per-account sign-in limiter.

## Crons (`convex/crons.ts`)

| Job | Interval | Function |
|---|---|---|
| recover stale investigation jobs | 1 min | `scans.recoverStale` |
| retention cleanup (raw uploads 24 h, scans 30 d) | 1 h | `scans.cleanupRetention` |
| expire threat indicators | 15 min | `threats.expireIndicators` |
| expire reputation cache | 1 h | `threats.cacheCleanup` |
| expire replay nonces | 10 min | `jobs.cleanupNonces` |
| expire extension sessions | 6 h | `extension.cleanupSessions` |
| expire pairing codes | 6 h | `extension.cleanupPairingCodes` (added) |

## Seed data (cloud and local, `backend/ai/scripts/seed.py`, idempotent)

| Item | Count | Labelling |
|---|---|---|
| Scam patterns (reviewed, multilingual en/hi/bn) | 49, each with a Gemini embedding | `verified`, with source |
| Official-domain references | 22 | curated reference list `fraudx-curated-official-domains-v1` |
| Reviewed campaign link | 1 | demo campaign |
| Threat indicators | 2: `careers-tcs-offer.test` (approved, `VERIFIED_MALICIOUS`) and `parcel-indiapost.test` (pending) | both `synthetic: true`, reserved `.test` TLD, shown as SYNTHETIC in the UI. The pending one never ships in the feed (S07). |

No historical scam records were fabricated. Similarity scores are shown as similarity, not probability.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| C1 | Critical (fixed) | Cloud deployment had no functions; the web app pointed at the cloud could not authenticate | pushed with approval |
| C2 | High (fixed) | Convex calls Core for every job, so cloud Convex plus a laptop Core left scans stuck in `queued` | Core now also starts the job itself, deduplicated on (scanId, attempt). Verified on the cloud. |
| C3 | Medium | On cloud + laptop, the stale-job cron's re-dispatch cannot reach Core, so a scan interrupted by a Core crash fails instead of retrying | documented. It is resolved when Core has a public URL (`BACKEND_URL`). |
| C4 | Low | Every cloud scan logs a `DISPATCH_FAILED` event because `BACKEND_URL` is unreachable | expected in this topology; harmless |
| C5 | Info | The local `convex dev` CLI rewrites `backend/.env.local` | `start-dev.sh` restores it |
