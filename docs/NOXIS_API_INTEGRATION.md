# NOXIS: API Integration

NOXIS Web and NOXIS Shield call NOXIS Core (FastAPI) for all analysis. NOXIS Web also talks to Convex directly for authentication and live updates. Typed clients:

- `frontend/src/lib/api.ts`: every `/v1/*` call, with a bearer token attached automatically and one retry after a forced refresh on 401. Uses AbortSignal timeouts and maps error codes to readable messages.
- `frontend/src/lib/auth.ts`: Convex Auth over HTTP (`auth:signInWithUsernamePassword`, `auth:signUpWithUsernamePassword`, `auth:refreshSession`, `auth:signOut`) plus authenticated Convex queries and mutations.
- `frontend/src/lib/live.ts`: `useLiveScan` subscribes to `scans:get`, `scans:events` and `scans:findings` over the Convex WebSocket. It falls back to REST polling every 1.5 s if the socket errors or stays silent for 6 s, and reports its mode (`reactive`, `polling` or `error`) on the page.
- `extension/src/background/serviceWorker.ts`: the `api()` helper, with the token read from `chrome.storage.session`, a refresh 2 minutes before expiry, and the token never sent to a different backend URL.

## Authentication on every `/v1/*` call

| Principal | Token | Verified by Core |
|---|---|---|
| User (web) | Convex Auth access JWT (ES256, about 60 s, refreshed automatically) | signature against the deployment's JWKS, issuer, audience, expiry. The user ID comes from the token, never from the request body. |
| Extension | `fxe1.*` HMAC token, 15 min, scopes `url:check`, `feed:read`, `scan:create` | signature, expiry, scope, and a live device session in Convex (revocation checked, cached about 15 s) |

## Endpoints

| Method & path | Principal | Purpose |
|---|---|---|
| `GET /health` | public | liveness |
| `GET /ready` | public | Convex reachable and functions deployed, Gemini, reputation providers, privacy engine, job backlog |
| `GET /version` | public | build info |
| `POST /v1/url/deep-scan` | user, extension (`url:check`) | fetch the page **on the server** (user-initiated only, never on navigation), analyse TLS, redirects, RDAP domain age, forms, scripts, scam wording, reputation (Safe Browsing + VirusTotal report lookup + reviewed feed) and a Gemini assessment. Returns verdict `dangerous / suspicious / caution / likely_safe / unknown`, risk and safety scores, per-category risk, signals and limitations. 12/min per user; cached 10 min per URL. |
| `POST /v1/scans` | user, extension (`scan:create`) | create an investigation (JSON or multipart image). Returns `202 {scanId}`. Text is redacted before storage or AI. |
| `GET /v1/scans?cursor=&limit=` | user | own history (paginated) |
| `GET /v1/scans/{id}` | user (owner) | status, attempt, input type |
| `GET /v1/scans/{id}/events?after=` | user (owner) | ordered agent events (`seq`) |
| `GET /v1/scans/{id}/findings` | user (owner) | evidence-linked findings |
| `GET /v1/scans/{id}/report` | user (owner) | trust report: `risk {score, band, coverage, contributions[{group, contribution, weight, coverage}]}`, findings, evidence, related patterns, agents, limitations, enforcement |
| `DELETE /v1/scans/{id}` | user (owner) | delete scan and derived data |
| `POST /v1/url/check` | user, extension (`url:check`) | quick reputation check (≤2 s budget, never waits on AI) |
| `GET /v1/threat-feed?since=` | user, extension (`feed:read`) | reviewer-approved indicators only |
| `POST /v1/extension/pairing` | user only | issue an 8-character one-time code bound to a PKCE S256 challenge (10 min, single use, hashed at rest) |
| `POST /v1/extension/pair` | public, rate-limited 10/min/IP | exchange code + verifier for an extension token and device session |
| `POST /v1/extension/session` | user only | direct session creation (used by tests and tooling) |
| `POST /v1/extension/refresh` | extension | rotate the token for the same session |
| `POST /v1/extension/revoke` | user (any own session) or extension (itself) | revoke a device session |
| `POST /v1/privacy/analyze`, `/v1/privacy/redact` | user | NOXIS Veil. Nothing is persisted. |
| `POST /v1/identity/analyze` | user | claimed organisation vs sender, links and text |
| `POST /v1/patterns/search` | user | vector and exact pattern search (`{text, category?, limit, consent}`) |
| `GET /v1/campaigns`, `/v1/campaigns/{id}`, `/v1/campaigns/{id}/graph` | user | NOXIS Nexus. Other users' reports are redacted. |
| `POST /v1/review/indicators/{id}`, `/v1/review/edges/{id}` | reviewer role | approve or reject indicators and campaign edges |
| `POST /v1/incidents` | user | recovery plan from enum scenarios (`message_received`, `otp_shared`, …) |
| `GET / PATCH / DELETE /v1/incidents/{id}` | user (owner) | read, update `status` / `completedSteps`, delete |
| `POST /v1/incidents/export` | user (owner) | PDF (`noxis-incident-*.pdf`) |
| `POST /internal/jobs` | Convex (HMAC) | job dispatch |

## Errors

Errors use `{"error": {"code", "message"}}` with codes such as `UNAUTHENTICATED`, `SESSION_REVOKED`, `FORBIDDEN_SCOPE`, `NOT_FOUND` (also returned for other users' resources, to avoid confirming that they exist), `RATE_LIMITED`, `INVALID_PAIRING_CODE`, `BACKLOG_FULL`, and validation `422`s. The web client turns these into short messages (`errorMessage()`).

## Contract fixes made during integration

| Was | Now |
|---|---|
| Incidents page sent free-text scenario labels, so the API returned 422 | sends the enum IDs from `INCIDENT_SCENARIOS` |
| Report page read `points` / `evidenceGroup` | reads `contribution` / `group` and shows the weight |
| Pattern search sent `{query}` | sends `{text, category, limit, consent}` |
| Identity page sent the wrong field names | sends `claimedOrganization`, `senderEmail`, `links`, `text` |
| Report page stayed on "not ready" | refreshes every 2 s until the scan is terminal |
| Extension had a mock fallback outside the extension context | removed. It now throws `ExtensionContextError`. |
