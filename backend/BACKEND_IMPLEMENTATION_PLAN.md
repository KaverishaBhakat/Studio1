# FRAUDX Backend Implementation Plan

Status of this document: plan written before implementation on 2026-12-18. Actual status lives in `BACKEND_READINESS.md`.

## 1. Repository audit (starting point)

| Area | Found | Action |
|---|---|---|
| `frontend/` | Next.js 16.5 landing page (Hero, Navbar, FeatureCards, About). No API calls, no auth, no data layer. | Preserve untouched. Dashboard integration is documented, not built here. |
| Backend | None. | Build everything under `backend/`: `backend/ai/` (FastAPI) and `backend/convex/` (Convex). |
| Database | None. `~/.convex` has local anonymous backend state, so a local Convex deployment can be run without a cloud account. | `backend/convex/` with `backend/package.json`. |
| `README.md` | Buildathon template mentioning Geniffy memory. | Leave the template sections for the team; add a FRAUDX backend section. Geniffy is outside this backend prompt and is not wired in. |
| `.env.example` | Only `GENIFFY_API_KEY`. | Keep it; backend variables go in `backend/ai/.env.example`. |
| Credentials | No Gemini, Safe Browsing or VirusTotal keys in the environment. | Real-provider tests are written but skipped without keys. These features are reported as BLOCKED BY EXTERNAL CONFIGURATION until run with keys. |
| Toolchain | Python 3.13, Node 26, Convex 1.52, `@convex-dev/auth` 2.1. | Python 3.11+ satisfied. |

Dependency notes:

- `@convex-dev/auth` 2.x is component-based (`setupConvexAuth`, per-method components). Its access tokens are ES256 JWTs, `aud=convex-auth`, issuer `${CONVEX_CLOUD_URL}/components/auth`, keys at `${CONVEX_CLOUD_URL}/.well-known/jwks.json`. FastAPI validates exactly these.
- The `emailPassword` method needs Resend, and Google OAuth needs client credentials bound at deploy time. The working login method is therefore **username + password**. Google OAuth is a documented, config-gated addition.
- Presidio's NLP engine needs a spaCy model. Our Indian-identifier and secret recognizers are pattern recognizers with checksum validators, which run with or without the spaCy model.

## 2. Architecture decisions

1. **Raw input never reaches Convex or Gemini unredacted.** Clients submit scans to FastAPI `POST /v1/scans`. FastAPI validates the user's Convex Auth JWT, runs the deterministic privacy gateway, strips image metadata and decodes QR codes locally, then creates the scan in Convex through a signed service call carrying the verified user id. Only redacted text and sanitized images are persisted.
2. **Convex owns the job lifecycle.** `scans.createForUser` inserts the scan and schedules `jobs.dispatch` (an action) which POSTs a signed job to FastAPI `/internal/jobs`. A Convex cron re-dispatches stale jobs once (attempt 2) and fails them after that. FastAPI keeps no durable state.
3. **FastAPI → Convex calls go through one signed HTTP action** (`POST /internal/call`) with an allowlist of operation names mapped to internal functions. HMAC-SHA256 over `timestamp.nonce.body`, 300 s max age, nonce stored in `replayNonces`.
4. **Convex → FastAPI dispatch** uses the same signature scheme. FastAPI keeps an in-memory nonce cache bounded by the max age (single instance; documented). Attempt numbers make duplicate or late jobs harmless: Convex rejects callbacks whose attempt is not the scan's current attempt or whose scan is terminal.
5. **User reads** (list, get, findings, events) are public Convex queries that enforce ownership with `getAuthUserId`. The dashboard subscribes to them directly for reactive updates. FastAPI GET routes forward the user's token to the same queries, so ownership logic lives in one place.
6. **Deterministic first, Gemini second.** Each agent runs deterministic detectors (regex, checksums, URL analysis, keyword lexicons in English, Hindi and Bengali) and, when Gemini is configured, adds Gemini findings. Every Gemini finding must quote an excerpt that occurs verbatim in the redacted input, or it is dropped. Without Gemini, scans finish as `partial` with deterministic findings.
7. **Risk engine is pure Python, versioned**, with recorded per-group contributions and coverage. Enforcement (block/warn) is a separate policy output.
8. **Extension tokens** are HMAC-signed by FastAPI (`EXTENSION_TOKEN_SECRET`), short-lived, scoped, and tied to a `deviceSessions` row that can be revoked. FastAPI checks revocation through Convex with a short cache.

## 3. Phases

| Phase | Scope | Exit test | Outcome (2026-12-18) |
|---|---|---|---|
| 1 Foundation | Convex schema + auth + signed `/internal/call`; FastAPI config, health, JWT validation, HMAC; Gemini and reputation clients | Local Convex deploys; sign-up returns a JWT that FastAPI validates; signed call round-trips; replay rejected | Met (live) |
| 2 Investigation | Privacy gateway, extraction, URL analysis, LangGraph workflow, agents, risk engine, report + critic | Pytest on graph with Gemini mocked and absent; end-to-end scan against local Convex reaches `partial`/`completed` | Met; Gemini path tested with a fake only |
| 3 Browser protection | `/v1/url/check`, reputation cache, threat indicators, feed versions, revocation, extension sessions | Pytest + live calls against local Convex | Met (live); provider path mocked |
| 4 Intelligence | Seed corpus, embeddings, vector search, exact-match fallback, campaign edges, graph API | Seed script runs; exact-match retrieval works; vector path tested with key or marked blocked | Exact-match + campaigns met (live); vector path BLOCKED (no Gemini key) |
| 5 Trust and recovery | Identity consistency, privacy API, incidents, PDF, localized guidance (en/hi/bn) | Pytest + PDF generated and inspected | Met (live PDF export) |
| 6 Readiness | Security tests, benchmark harness, Dockerfile, `render.yaml`, docs | Test suite green; benchmark numbers recorded as measured | Tests green (112); config D measured, A/B/C BLOCKED; Dockerfile not built |

## 4. Explicitly out of scope for this pass

- The WXT browser extension itself (only its backend contracts and DNR-compatible feed format are built).
- Dashboard UI work in `frontend/`.
- Secondary features (family sharing, voice, second-provider fusion, deepfake analysis, breach checks).

## 5. Layout

```text
backend/
├── package.json          # Convex + Convex Auth
├── convex/               # schema, auth, functions, HTTP actions, crons
├── ai/                   # FastAPI + LangGraph service (Python 3.11+)
│   ├── app/
│   ├── tests/
│   ├── scripts/          # seed and benchmark scripts
│   ├── requirements.txt
│   └── Dockerfile
├── datasets/             # scam_patterns.json, evaluation.json
└── docs/                 # ARCHITECTURE, API_REFERENCE, SECURITY, DEPLOYMENT, DEMO_GUIDE
```

`frontend/` is untouched.
