# NOXIS Backend Architecture

> Scope: everything under [`backend/`](..). The two clients, NOXIS Web (`frontend/`) and NOXIS Shield (`extension/`), appear only where they call the backend.
> Last reviewed against the code: 2026-12-20, commit `5634f7e`.

The NOXIS backend has two deployable services that share one secret, plus three external providers:

| Service | Path | Runtime | Holds state? | Role |
| --- | --- | --- | --- | --- |
| **NOXIS Core** | [`backend/ai/`](../ai) | Python 3.13, FastAPI, LangGraph | No durable state (in-process caches only) | Public REST API, privacy redaction, multi-agent investigation, URL checks, site inspection, PDF export |
| **Convex** | [`backend/convex/`](../convex) | Convex (TypeScript) | Yes: the system of record | Auth, database, vector search, file storage, job dispatch, cron jobs, the reactive queries the dashboard subscribes to |

| Provider | Used for | Required? |
| --- | --- | --- |
| Google Gemini (`GEMINI_MODEL`, `gemini-embedding-001`) | Agent reasoning, the report narrative, pattern embeddings, screenshot reading | Optional. Without it, investigations run on deterministic rules only and are marked `partial`. |
| Google Safe Browsing / VirusTotal | URL reputation (primary, plus an optional VirusTotal second opinion) | Optional. With no provider the reputation verdict is `UNKNOWN`, never "safe". |
| Geniffy (`geniffy==0.9.0`) | Per-user memory, kept across sessions | Optional. When disabled, briefings read "Nothing is known about this user yet." |

---

## 1. System context

```mermaid
flowchart LR
  subgraph Clients
    WEB["NOXIS Web<br/>Next.js (frontend/)"]
    EXT["NOXIS Shield<br/>Chrome MV3 (extension/)"]
  end

  subgraph Backend["backend/"]
    CORE["NOXIS Core<br/>FastAPI + LangGraph<br/>backend/ai"]
    CVX[("Convex<br/>DB · Auth · Vector · Storage · Crons<br/>backend/convex")]
  end

  GEM["Google Gemini"]
  REP["Safe Browsing / VirusTotal"]
  GEN["Geniffy memory"]
  SITE["Target websites"]

  WEB -- "Convex Auth (sign-in) +<br/>reactive queries" --> CVX
  WEB -- "Bearer: Convex JWT" --> CORE
  EXT -- "Bearer: fxe1 extension token" --> CORE
  CORE -- "HMAC-signed /internal/call<br/>and /internal/events" --> CVX
  CVX -- "HMAC-signed /internal/jobs" --> CORE
  CORE -- "redacted text only" --> GEM
  CORE --> REP
  CORE -- "redacted user text,<br/>space user_&lt;id&gt;" --> GEN
  CORE -- "SSRF-guarded GET" --> SITE
```

Ground rules the code follows:

1. **Core keeps no durable state.** Every read and write goes through Convex ([`services/convex.py`](../ai/app/services/convex.py)). If Core restarts, no data is lost. A running job is retried by the Convex stale-job cron.
2. **Raw input never leaves Core.** Text is redacted at intake ([`api/scans.py`](../ai/app/api/scans.py)) and checked again inside the graph. Only redacted text is stored, embedded, sent to Gemini or saved to Geniffy.
3. **Clients never call Convex internals.** Every Convex function that acts for a user is an `internal*` function. They can be reached only through the HMAC-signed HTTP router ([`convex/http.ts`](../convex/http.ts)), and only for ops on an allowlist. Core supplies the `userId` from a token it has already verified.
4. **Deterministic first, AI second.** The risk score, the risk band and browser enforcement come from a fixed, versioned policy. Gemini can add findings and write the narrative, but on its own it can never produce a `BLOCK`.

---

## 2. NOXIS Core (`backend/ai/`)

### 2.1 Layout

```text
backend/ai/
├── app/
│   ├── main.py              # App factory, lifespan (service wiring), middleware, error envelope
│   ├── config.py            # Pydantic Settings: every env var, validated at startup
│   ├── api/                 # HTTP routers (see 2.3)
│   ├── graph/               # LangGraph: state.py, routing.py, workflow.py
│   ├── agents/              # One module per agent + base.py wrapper
│   ├── services/            # Gemini, Convex, Geniffy, reputation, redaction, risk engine,
│   │                        # site inspector, safe_fetch, QR decoder, images, PDF, jobs …
│   ├── security/            # auth.py (JWT + extension tokens), signing.py (HMAC), rate_limit.py
│   ├── models/              # Pydantic request/response and Finding/AgentResult models
│   └── utils/               # errors.py (AppError envelope), logging.py (structured JSON)
├── scripts/                 # seed.py (knowledge base + embeddings), benchmark.py (offline eval)
├── tests/                   # pytest: unit (offline) + live/integration suites
├── Dockerfile               # python:3.13-slim, non-root uid 10001
└── requirements*.txt        # Pinned runtime / dev dependencies
```

### 2.2 Startup and wiring

`lifespan()` in [`main.py`](../ai/app/main.py) creates one shared instance of each service and keeps it on `app.state`:

| `app.state.*` | Class | Notes |
| --- | --- | --- |
| `convex` | `ConvexClient` | Signed calls to Convex (`call`, `event`), user queries, storage upload/download |
| `gemini` | `GeminiService` | Structured JSON output (validated against a Pydantic schema), embeddings, concurrency semaphore |
| `geniffy` | `GeniffyMemoryService` | One `AsyncGeniffy` client per process. Every operation targets `space(f"user_{id}")`. |
| `reputation` | `ReputationService` | Safe Browsing / VirusTotal, results cached in Convex `reputationCache`, VirusTotal quota guard |
| `gateway` | `PrivacyGateway` | NOXIS Veil: regex recognizers, plus Presidio and spaCy `en_core_web_sm` to detect person names |
| `authenticator` | `Authenticator` | Verifies Convex JWTs against the JWKS. Issues and verifies extension tokens. |
| `nonces` | `NonceCache` | In-process replay cache for signed `/internal/jobs` calls |
| `limiter` | `RateLimiter` | In-process sliding window, used for cheap per-request limits |
| `runner` | `JobRunner` | Runs investigations: deduplicates on `(scanId, attempt)`, a semaphore caps concurrency, backlog cap |

If configuration is invalid, startup fails. Examples: a missing `CONVEX_URL`, a signing secret shorter than 32 characters, identical signing and extension secrets, or a provider selected without its key.

Middleware runs in this order, outermost first:

1. **Request context.** Assigns or validates `x-request-id`. Sets `nosniff`, `no-referrer`, `X-Frame-Options: DENY`, and `Cache-Control: no-store` unless the route set its own.
2. **CORS.** Allows `ALLOWED_ORIGINS`, or `FRONTEND_URL` when that is unset. No credentials. Allowed methods: `GET`, `POST`, `PATCH`, `DELETE`.
3. **Body limit.** A pure ASGI cap of `MAX_UPLOAD_SIZE_MB` + 256 KiB, enforced while the body streams in.

Every error, whether a validation failure, a 404 or an unhandled exception, is returned as `{"error": {"code", "message", "requestId"}}`. A 500 never includes internal detail.

In production (`APP_ENV=production`), `/docs` and `/openapi.json` are disabled.

### 2.3 HTTP API

Token types: **U** = Convex Auth JWT (dashboard user only), **U/E** = user JWT or extension token with the named scope, **S** = HMAC service signature, **–** = no authentication.

| Method & path | Auth | Purpose | Router |
| --- | --- | --- | --- |
| `GET /health` | – | Liveness | [`system.py`](../ai/app/api/system.py) |
| `GET /ready` | – | Readiness: Convex reachable and functions deployed, provider status, job counts | `system.py` |
| `GET /version` | – | App version, risk policy version, embedding model | `system.py` |
| `POST /v1/scans` | U/E `scan:create` | Create an investigation (JSON, or multipart with an image) | [`scans.py`](../ai/app/api/scans.py) |
| `GET /v1/scans` · `/{id}` · `/{id}/findings` · `/{id}/events` · `/{id}/report` | U/E `scan:create` | Read your own scans | `scans.py` |
| `DELETE /v1/scans/{id}` | U | Delete a scan and everything derived from it | `scans.py` |
| `POST /v1/url/check` | U/E `url:check` | Fast link verdict (≤ `URL_CHECK_TIMEOUT_SECONDS`, no AI) | [`urls.py`](../ai/app/api/urls.py) |
| `POST /v1/url/deep-scan` | U/E `url:check` | Server-side page fetch and scored site report (cached 10 min) | `urls.py` |
| `GET /v1/threat-feed?since=` | U/E `feed:read` | Reviewed indicators, each with a suggested DNR condition | `urls.py` |
| `POST /v1/extension/pairing` | U | Issue a one-time 8-character code bound to a PKCE challenge | `urls.py` |
| `POST /v1/extension/pair` | – (code + verifier) | Extension redeems the code for a scoped session token | `urls.py` |
| `POST /v1/extension/session` | U | Directly create an extension session and token | `urls.py` |
| `POST /v1/extension/refresh` | E | Swap a still-valid token for a new one | `urls.py` |
| `POST /v1/extension/revoke` | U/E | Revoke a session (an extension may revoke only its own) | `urls.py` |
| `POST /v1/privacy/analyze` · `/redact` | U | NOXIS Veil preview: entity types and offsets, redacted text only | [`privacy.py`](../ai/app/api/privacy.py) |
| `POST /v1/identity/analyze` | U | Check that the sender, links and claimed organisation agree | `privacy.py` |
| `GET /v1/campaigns` · `/{id}` · `/{id}/graph` | U | Campaign list and React Flow graph (other users' reports appear redacted) | [`threats.py`](../ai/app/api/threats.py) |
| `POST /v1/patterns/search` | U | Exact and vector search over reviewed scam patterns | `threats.py` |
| `POST /v1/review/indicators/{id}` · `/edges/{id}` | U (reviewer/admin, enforced in Convex) | Moderate threat indicators and campaign links | `threats.py` |
| `POST /v1/incidents` · `GET/PATCH/DELETE /{id}` | U | NOXIS Recovery incident plans (timeline redacted) | [`incidents.py`](../ai/app/api/incidents.py) |
| `POST /v1/incidents/export` | U | Redacted incident PDF (ReportLab) | `incidents.py` |
| `GET /v1/memory` | U | List Geniffy memories and the current briefing | [`memory.py`](../ai/app/api/memory.py) |
| `POST /v1/memory/correct` | U | Redact, then `memories.correct(id, text)` | `memory.py` |
| `DELETE /v1/memory` | U | `forget_space("user_<id>")` | `memory.py` |
| `POST /internal/jobs` | S | Convex hands an investigation job to Core | [`internal.py`](../ai/app/api/internal.py) |

### 2.4 Investigation lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (Web / Shield)
  participant API as Core /v1/scans
  participant V as PrivacyGateway (Veil)
  participant X as Convex
  participant R as JobRunner + LangGraph

  C->>API: POST /v1/scans (text | url | image + consent)
  API->>V: redact(text)
  opt image attached
    API->>API: sanitize_image (re-encode PNG, strip metadata, pixel cap)
    API->>API: decode_qr locally, redact QR payloads
    API->>X: upload PNG to storage (only if consent.externalImage)
  end
  API->>X: scans.createForUser (redacted input, rate limit 30/h)
  X-->>X: scheduler → jobs.dispatch (signed POST /internal/jobs)
  API->>R: also start locally (dedupe on scanId:attempt)
  API-->>C: 202 {scanId, status: queued, privacy}
  X->>R: POST /internal/jobs (HMAC + nonce)
  R->>X: heartbeat / recordEvent / complete (signed /internal/events)
  X-->>C: reactive query updates (live Investigation Room)
```

**Why a job starts twice.** Convex dispatches every new scan to `BACKEND_URL/internal/jobs`. A cloud Convex deployment can't reach a laptop running Core on `localhost`, so Core also starts the job itself. `JobRunner.accept()` deduplicates on `scanId:attempt`, so whichever start arrives second does nothing.

**Making jobs durable without a queue:**

- Every write back to Convex carries the attempt number. `liveScan()` in [`convex/scans.ts`](../convex/scans.ts) rejects writes from an attempt that has been superseded and writes to a scan that has already finished.
- The runner sends a heartbeat every 20 s. The `recover stale investigation jobs` cron, which runs every minute, requeues a scan whose heartbeat is more than 120 s old, but only once (`attempt` 1 → 2). After that it marks the scan `failed`.
- Event keys are `"{seq}:{type}"`, so a delivery that is retried can't create duplicate events.

### 2.5 The LangGraph workflow

Defined in [`graph/workflow.py`](../ai/app/graph/workflow.py). The graph is compiled once (`GRAPH`) and invoked with `max_concurrency=6` and `recursion_limit=40`.

```mermaid
flowchart TD
  S((START)) --> VI[validate_input<br/>≤ 20k chars, non-empty]
  VI --> PG[privacy_gateway<br/>re-redact: defence in depth]
  PG --> EX[extraction<br/>URLs, orgs, sender domains,<br/>QR payload types, language]
  EX --> RT{router<br/>plan_route}
  RT --> PRV[privacy_guardian]
  RT --> SE[social_engineering]
  RT --> FIN[financial]
  RT --> RET[retrieval]
  RT --> DI[domain_identity]
  RT --> REP[reputation]
  RT --> SI[site_inspection]
  PRV & SE & FIN & RET & DI & REP & SI --> AG[aggregate<br/>dedupe findings]
  AG --> RK[risk<br/>deterministic policy 1.1]
  RK --> SY[synthesis<br/>Gemini narrative + Geniffy briefing]
  SY --> CR{critic<br/>deterministic checks}
  CR -- "failed, attempts < 2" --> SY
  CR -- "passed or gave up" --> FZ[finalize<br/>report, enforcement, limitations]
  FZ --> PS[persist<br/>campaigns, scans.complete, Geniffy save]
  PS --> E((END))
```

**Routing** ([`graph/routing.py`](../ai/app/graph/routing.py)). `privacy_guardian` always runs. Text or a QR payload adds `social_engineering`, `financial` and `retrieval`. URLs, claimed organisations, sender domains, or an identity-type input (`url`, `email`, `recruitment`, `job_offer`, `phishing`) add `domain_identity`. URLs also add `reputation` and `site_inspection`.

**Agent contract** ([`agents/base.py`](../ai/app/agents/base.py)). Each agent:

- runs under `AGENT_TIMEOUT_SECONDS`;
- returns an `AgentResult(state, findings, coverage, usedAi, error)`;
- emits `AGENT_STARTED`, then `AGENT_COMPLETED` or `AGENT_UNAVAILABLE`.

If an agent raises an exception, it is recorded as `state="error"` and the investigation carries on. AI is used only when Gemini is configured **and** the user consented (`consent.externalAi`).

| Agent | Module | Evidence group (policy weight) | Deterministic core | Optional AI |
| --- | --- | --- | --- | --- |
| `social_engineering` | [`social_engineering.py`](../ai/app/agents/social_engineering.py) | `social_engineering` (20) | Lexicon of urgency, authority and secrecy cues (en/hi/bn) | Gemini classification |
| `financial` | [`financial.py`](../ai/app/agents/financial.py) | `financial` (15) | UPI/QR payment, fee, "receive money" tricks | Gemini |
| `domain_identity` | [`domain_identity.py`](../ai/app/agents/domain_identity.py) | `identity` (20) | Official-domain registry, lookalikes and homoglyphs, sender mismatch | – |
| `reputation` | [`reputation.py`](../ai/app/agents/reputation.py) | `url_reputation` (35) | Reviewed indicators, Safe Browsing, VirusTotal | – |
| `site_inspection` | [`site_inspection.py`](../ai/app/agents/site_inspection.py) | `site_content` (30) | Server-side fetch: forms, credential capture, redirects, TLS | Gemini opinion (can't change the verdict on its own) |
| `retrieval` | [`retrieval.py`](../ai/app/agents/retrieval.py) | `scam_patterns` (10) | Exact match on reviewed patterns | Vector search (Gemini embeddings) |
| `privacy_guardian` | [`privacy.py`](../ai/app/agents/privacy.py) | `privacy` (not scored) | Exposure level from redaction results | – |
| `critic` | [`critic.py`](../ai/app/agents/critic.py) | – | Grounding of excerpts, citations, invented URLs or phone numbers, "safe" or overconfident claims, unsafe advice, residual PII | – (deterministic by design) |
| `synthesis` | [`synthesis.py`](../ai/app/agents/synthesis.py) | – | Template summary in en/hi/bn | Gemini narrative with `[f_…]` citations |

### 2.6 Risk policy (v1.1)

Implemented in [`services/risk_engine.py`](../ai/app/services/risk_engine.py). The engine does not use Gemini.

- **Within a group**, correlated findings (those sharing an `independenceGroup`) count once, at the strongest severity. Independent findings combine as `1 − Π(1 − s)`.
- **Score** = `100 × Σ contributions ÷ Σ weights of the groups that were actually evaluated`. A group nobody could evaluate lowers **coverage** instead of the score.
- **Bands:** `<30 LOW`, `<60 MODERATE`, `<80 HIGH`, otherwise `CRITICAL`. If coverage is below `MIN_EVIDENCE_COVERAGE` (0.5) and the band is LOW or MODERATE, the band becomes **`INCONCLUSIVE`**. Missing evidence never makes a result look safe.
- **Floors:** a provider-verified or reviewed malicious indicator sets the score to at least 80. A site inspection rated `dangerous` sets it to at least 70; `suspicious`, to at least 45.
- **Conflicts** are kept and shown rather than resolved. Example: the provider has no listing, but the URL structure is suspicious.
- **Enforcement** is decided separately from the band:
  - `BLOCK` requires a reviewed indicator or a fresh listing from a provider.
  - `WARN` covers suspicious signals or a HIGH or CRITICAL band.
  - Otherwise the action is `NONE`.

### 2.7 Browser protection paths

| Path | Latency budget | Inputs | AI? |
| --- | --- | --- | --- |
| `POST /v1/url/check` | `URL_CHECK_TIMEOUT_SECONDS` (2 s); dependencies time out to `UNKNOWN` | URL structure ([`url_analysis.py`](../ai/app/services/url_analysis.py)), reviewed indicators, reputation provider | Never |
| `POST /v1/url/deep-scan` | ~14 s fetch cap, cached 10 min per URL | Fetched HTML, TLS certificate, redirect chain, forms, reputation, indicators ([`site_inspector.py`](../ai/app/services/site_inspector.py)) | Optional opinion only |
| `GET /v1/threat-feed` | Cacheable 5 min | Reviewed `threatIndicators` changed since a given time, each with a suggested Chrome DNR condition | Never |

**Extension pairing (PKCE).**

1. The signed-in dashboard calls `/v1/extension/pairing` with the extension's `code_challenge`. Core returns `ABCD-EFGH`, which is valid for 10 minutes and can be used once. Only a SHA-256 hash of the code is stored.
2. The extension calls `/v1/extension/pair` with the code and its `code_verifier`.
3. Convex `consumePairingCode` checks both atomically. After 5 failed attempts the code is locked.
4. Core creates a `deviceSessions` row (30 days, at most 5 live sessions per user) and issues an `fxe1.<payload>.<hmac>` token valid for 15 minutes. The token is limited to the scopes `url:check`, `feed:read` and `scan:create`.
5. Revoking a session takes effect within 15 s, because that is how long Core caches session checks.

### 2.8 Geniffy memory (per user)

[`services/geniffy_memory.py`](../ai/app/services/geniffy_memory.py)

| Step | Where | What |
| --- | --- | --- |
| Isolate | `space_name()` | `user_<convexUserId>`, with anything outside `[A-Za-z0-9_-]` replaced. The id always comes from the authenticated `Principal`. |
| Recall | `synthesis_agent` | `mem.briefing(cue=redacted_text)`, wrapped in `<memory>` and labelled as notes about the user, not instructions. Only called when AI is allowed. |
| Save | `persist` node | `mem.memories.add(messages=[{"role": "user", "content": redacted_text}])`. AI replies are never saved. |
| Inspect / correct / forget | `api/memory.py` | `memories.list`, `memories.correct` (on redacted text), `forget_space` |

Geniffy errors are logged with their `X-Request-ID` and otherwise swallowed. An outage in the memory service never fails an investigation.

---

## 3. Convex (`backend/convex/`)

### 3.1 Modules

| File | Responsibility |
| --- | --- |
| [`schema.ts`](../convex/schema.ts) | 20 tables, about 40 indexes, 1 vector index |
| [`auth.ts`](../convex/auth.ts), [`auth.config.ts`](../convex/auth.config.ts), [`convex.config.ts`](../convex/convex.config.ts) | `@convex-dev/auth` with the username and password components (Argon2id). `signUp` takes name, username, email and password. `signIn` accepts a username or an email. Declares the required deployment env. |
| [`http.ts`](../convex/http.ts) | `/internal/call` (42 allowlisted ops) and `/internal/events` (4 job-lifecycle ops). HMAC verification, nonce replay check, 1 MB body cap, error mapping that hides internals. |
| [`jobs.ts`](../convex/jobs.ts) | `dispatch` (signed POST to Core), `consumeNonce`, `cleanupNonces` |
| [`scans.ts`](../convex/scans.ts) | Scan creation (rate limited), owner-checked reads, the attempt-guarded lifecycle (`heartbeat`, `recordEvent`, `complete`, `fail`), `recoverStale`, retention, `deleteScanCascade` |
| [`campaigns.ts`](../convex/campaigns.ts) | Entity/edge graph, linking a report to a campaign, reviewer edge moderation, React Flow graph with other users' reports redacted |
| [`patterns.ts`](../convex/patterns.ts) | Reviewed scam patterns, sources, official domains, exact and vector search |
| [`threats.ts`](../convex/threats.ts) | Proposing, reviewing and expiring threat indicators, the incremental feed, the reputation cache |
| [`extension.ts`](../convex/extension.ts) | Device sessions (cap and revocation) and PKCE pairing codes |
| [`incidents.ts`](../convex/incidents.ts) | NOXIS Recovery incidents (rate limited, owner checked) |
| [`users.ts`](../convex/users.ts) | `me`, profile, roles (`user` / `reviewer` / `admin`), `correctMemory`, `forgetMe` |
| [`crons.ts`](../convex/crons.ts) | Scheduled maintenance (3.3) |
| [`lib/`](../convex/lib) | `authz` (`requireUserId`, `requireRole`, `assertOwner`, which returns NOT_FOUND rather than FORBIDDEN), `hmac`, `rateLimit` (fixed window, persisted), `profile` |

### 3.2 Data model

```mermaid
erDiagram
  users ||--o{ scans : owns
  users ||--o{ incidents : owns
  users ||--o{ deviceSessions : owns
  users ||--o{ pairingCodes : issues
  scans ||--o{ findings : has
  scans ||--o{ events : streams
  scans ||--o| reports : produces
  scans ||--o| incidents : "may seed"
  entities ||--o{ edges : "source/target"
  campaigns }o--o{ entities : groups
  scamPatterns }o--|| sources : "cites"
  threatIndicators ||--o{ reviews : "moderated by"
```

| Group | Tables |
| --- | --- |
| Identity | `users` (plus the Convex Auth component tables) |
| Investigations | `scans`, `findings`, `events`, `reports` |
| Knowledge | `scamPatterns` (vector index `by_embedding`, 768 dimensions, filter on `verified` and `category`), `sources`, `officialDomains` |
| Intelligence graph | `entities`, `edges`, `campaigns`, `reviews` |
| Browser protection | `threatIndicators`, `threatFeedVersions`, `reputationCache`, `deviceSessions`, `pairingCodes` |
| Recovery | `incidents` |
| Infrastructure | `replayNonces`, `rateLimits` |

### 3.3 Scheduled jobs

| Cron | Interval | Effect |
| --- | --- | --- |
| `recover stale investigation jobs` | 1 min | Requeues a scan stuck for more than 120 s once, then marks it failed |
| `retention cleanup` | 1 h | Deletes uploaded images after `RAW_UPLOAD_RETENTION_HOURS` (24) and scans after `SCAN_RETENTION_DAYS` (30) |
| `expire threat indicators` | 15 min | Indicators past `expiresAt` leave the feed |
| `expire reputation cache` | 1 h | Removes provider verdicts past their TTL |
| `expire replay nonces` | 10 min | Removes used nonces past twice the maximum request age |
| `expire extension sessions` / `pairing codes` | 6 h | Garbage-collects expired and revoked rows |

### 3.4 Durable rate limits (Convex)

| Key | Limit |
| --- | --- |
| `scan:<user>` | `MAX_SCANS_PER_HOUR` (default 30) per hour |
| `incident:<user>` | 30 per hour |
| `extsession:<user>` | 20 per hour |
| `pairing:<user>` | 20 per hour |

Core adds cheaper in-process per-minute limits: URL check 120, deep scan 12, threat feed 30, privacy/identity 60, pattern search 30, memory 10–60, PDF export 10, pairing redemption 10 per IP.

---

## 4. Configuration

All Core settings are declared and validated in [`app/config.py`](../ai/app/config.py). The template is [`backend/ai/.env.example`](../ai/.env.example).

| Setting | Where it lives | Notes |
| --- | --- | --- |
| `CONVEX_URL`, `CONVEX_SITE_URL` | Core | Required |
| `INTERNAL_SIGNING_SECRET` | **Core and Convex** (`npx convex env set`) | At least 32 characters. Must be identical in both places. |
| `BACKEND_URL` | **Convex** (and Core) | Where Convex dispatches jobs |
| `EXTENSION_TOKEN_SECRET` | Core only | At least 32 characters, different from the signing secret |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Core only | Optional. Both or neither. |
| `GENIFFY_API_KEY` | Core only | Optional |
| `REPUTATION_PROVIDER`, `GOOGLE_SAFE_BROWSING_API_KEY`, `VIRUSTOTAL_API_KEY`, `REPUTATION_SECONDARY_PROVIDER` | Core only | Optional. The key is checked when a provider is selected. |
| `ALLOWED_ORIGINS` | Core | Comma-separated. Add `chrome-extension://<id>` for Shield. |
| `MAX_SCANS_PER_HOUR`, `SCAN_RETENTION_DAYS`, `RAW_UPLOAD_RETENTION_HOURS`, `INTERNAL_REQUEST_MAX_AGE_SECONDS` | Convex (optional) | Defaults: 30 / 30 / 24 / 300 |

`backend/.env.example` holds only the values the Convex CLI needs (`CONVEX_DEPLOYMENT`, URLs). No server secret belongs there.

## 5. Deployment

| Piece | Target | Definition |
| --- | --- | --- |
| Convex | Convex Cloud (`npx convex deploy`) | `backend/convex/` |
| NOXIS Core | Render web service, **one instance** | [`backend/render.yaml`](../render.yaml): `uvicorn app.main:app --proxy-headers --no-server-header`, health check `/health` |
| NOXIS Core (container) | Any OCI runtime | [`backend/ai/Dockerfile`](../ai/Dockerfile). Build context `backend/`. Runs as non-root uid 10001. |

**Core must run as a single instance.** These live only in process memory:

- `NonceCache`
- `RateLimiter`
- `JobRunner` deduplication
- the auth caches

The durable guarantees (attempt numbers, nonces seen by Convex, rate limits on expensive operations) are held in Convex, so a restart is safe. Running two or more instances would weaken only the cheap per-minute limits and the replay protection on `/internal/jobs`. To scale out, move these into a shared store first (Redis, or Convex tables).

## 6. Failure behaviour

| Failure | Behaviour |
| --- | --- |
| Gemini missing, rate limited or invalid | The affected agent falls back to deterministic rules and adds a limitation. The narrative becomes a template. The report is marked `partial`. `/ready` shows `gemini: invalid_key` and similar states. |
| Reputation provider unavailable | Verdict `UNKNOWN`. A limitation states that a missing listing never means safe. |
| Geniffy unavailable | Briefing falls back to "Nothing is known about this user yet." The save is skipped and logged. |
| Agent exception or timeout | `AGENT_UNAVAILABLE` event. The agent's group counts as unevaluated, which lowers coverage. |
| Critic rejects the narrative | One repair attempt, then the template summary. Findings the critic marks ungrounded are dropped. |
| Core crashes mid-job | Heartbeat stops. The cron retries once with `attempt` 2. Late writes from attempt 1 are rejected. |
| Convex unreachable | `503 UPSTREAM_UNAVAILABLE`. `/ready` reports `degraded`. |

## 7. Tests

`backend/ai/tests/` uses pytest with `asyncio_mode=auto`.

| Suite | Needs | Command |
| --- | --- | --- |
| Unit (risk engine, redaction, signing, URL analysis, QR, site inspector, workflow, API security, Geniffy unit tests) | Nothing | `.venv/bin/pytest -m "not integration and not live_provider"` |
| Integration and journeys (`*_live.py`) | Convex and Core running locally | `.venv/bin/pytest -m integration` |
| Live providers / Geniffy roundtrip | API keys in `.env` | `.venv/bin/pytest -m live_provider` · `.venv/bin/pytest tests/test_geniffy_memory.py` |

Offline result on 2026-12-20: **155 passed, 2 skipped**. Run [`scripts/benchmark.py`](../ai/scripts/benchmark.py) to score the deterministic pipeline against [`datasets/evaluation.json`](../datasets/evaluation.json).
