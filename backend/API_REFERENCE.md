# FRAUDX API reference

Base URL: the FastAPI service (`BACKEND_URL`). Interactive docs at `/docs` exist only outside production. All bodies are JSON unless stated.

## Authentication

| Token | How obtained | Used by | Accepted on |
|---|---|---|---|
| **User token** — Convex Auth access JWT (ES256, ~60 s; refresh with Convex Auth `refreshSession`) | `auth:signInWithUsernamePassword` / `auth:signUpWithUsernamePassword` via the Convex client | dashboard | every `/v1/*` endpoint |
| **Extension token** — `fxe1.<payload>.<sig>` (15 min) | `POST /v1/extension/session` with a user token (pairing), then `POST /v1/extension/refresh` | WXT extension | only endpoints whose scope it carries: `url:check`, `feed:read`, `scan:create` |

Send `Authorization: Bearer <token>`. Endpoints marked *user only* reject extension tokens with `403 USER_TOKEN_REQUIRED`. Revoking an extension session invalidates its tokens within ≤15 s (session check cache).

## Errors

Every error uses one envelope; no stack traces or internals are returned:

```json
{"error": {"code": "NOT_FOUND", "message": "…", "requestId": "9b51…", "details": {}}}
```

| Status | Codes |
|---|---|
| 400 | `INVALID_ARGUMENTS`, `INVALID_ATTEMPT`, `INVALID_JOB`, `MALFORMED_IMAGE`, `HTTP_ERROR` |
| 401 | `UNAUTHENTICATED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, `INVALID_SIGNATURE` |
| 403 | `FORBIDDEN`, `INSUFFICIENT_SCOPE`, `USER_TOKEN_REQUIRED`, `EXTENSION_TOKEN_REQUIRED` |
| 404 | `NOT_FOUND` (also returned for other users' resources — existence is not revealed) |
| 409 | `REPLAYED_REQUEST` (internal endpoints) |
| 413 | `FILE_TOO_LARGE`, `IMAGE_TOO_LARGE`, `REQUEST_TOO_LARGE` |
| 415 | `UNSUPPORTED_FILE_TYPE`, `FILE_TYPE_MISMATCH` |
| 422 | `INVALID_REQUEST`, `EMPTY_INPUT`, `IMAGE_REQUIRED`, `INVALID_DECISION`, `SESSION_ID_REQUIRED` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |
| 503 | `BACKLOG_FULL`, `UPSTREAM_UNAVAILABLE` |

Every response carries `x-request-id`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer`, and `cache-control: no-store` unless stated.

## System

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | Liveness. No dependencies checked. |
| GET | `/ready` | Convex reachability, Gemini/provider configured state, privacy engine, job backlog. |
| GET | `/version` | Name, app version, risk policy version. |

## Investigations — scope `scan:create`

### `POST /v1/scans` → 202

JSON:

```json
{"inputType": "sms", "text": "…", "preferredLanguage": "hi",
 "consent": {"externalAi": false, "externalImage": false, "reputationLookup": true}}
```

`inputType`: `text, sms, whatsapp, email, url, screenshot, qr, job_offer, recruitment, financial_request, phishing`. `text` ≤ 20 000 chars. Consent defaults: no AI, no image sharing, reputation lookups on.

Multipart (images): fields `file` (PNG/JPEG/WebP, ≤ `MAX_UPLOAD_SIZE_MB`, ≤ `MAX_IMAGE_PIXELS`), `inputType`, optional `text`, `consent` (JSON string), `preferredLanguage`.

Response: `{"scanId", "status": "queued", "privacy": {"detectedTypes": [...], "redactedCount": n}, "qr": {...}|null}`. Raw values are never echoed. Limit: 30 scans/hour/user.

### Reading results

| Method | Path | Returns |
|---|---|---|
| GET | `/v1/scans?cursor=&limit=` | `{page: [scan], isDone, continueCursor}` |
| GET | `/v1/scans/{scanId}` | scan: `scanId, status (queued/running/completed/partial/failed), inputType, redactedInput, language, attempt, createdAt, …` |
| GET | `/v1/scans/{scanId}/findings` | findings with `findingId, agent, indicatorType, evidenceGroup, severity, excerpt, sourceRef, verification, origin, explanation` |
| GET | `/v1/scans/{scanId}/events?after=seq` | ordered events `{seq, type, eventKey, data, createdAt}` (poll for progress) |
| GET | `/v1/scans/{scanId}/report` | `{status, report}` |
| DELETE | `/v1/scans/{scanId}` | 204; *user only*; cascades findings, events, image, campaign report entity |

Report contract (keys): `scanId, status, language, risk {score|null, rawScore, band, coverage, policyVersion, contributions, rulesApplied, conflicts, disclaimer}, enforcement {action, reason}, classification {category, summary, explanation, summarySource: ai_validated|template, language}, findings[{…, evidenceIds}], identity, privacy, reputation, relatedPatterns[{patternKey, title, category, matchType, similarity, source}], relatedCampaigns, candidateLinks, extraction, conflicts, agents, critic, recommendedActions, incidentResponse, limitations, generatedAt`. Every `evidenceIds` entry resolves to a finding of the scan (enforced by Convex).

## Browser protection

### `POST /v1/url/check` — scope `url:check`, 120/min

```json
{"url": "https://portal.example.test/login", "requestId": "nav-0001"}
```

Response:

```json
{"requestId": "nav-0001", "verdict": "VERIFIED_MALICIOUS|SUSPICIOUS|NO_THREAT_DETECTED|UNKNOWN",
 "enforcement": {"action": "BLOCK|WARN|NONE", "reason": "…"},
 "evidenceIds": ["…"], "evidence": [{"evidenceId", "kind": "provider|reviewed_indicator|url_structure", "source", "verdict", "detail", "observedAt", "expiresAt", "synthetic"}],
 "normalizedUrl": "https://portal.example.test/login", "checkedAt": 0, "expiresAt": 0,
 "policyVersion": "1.0", "providerStatus": "ok|not_configured|unavailable|rate_limited|ineligible|timeout", "latencyMs": 0, "notice": "…"}
```

Rules: total budget `URL_CHECK_TIMEOUT_SECONDS` (2 s). Non-http(s) schemes → 422. Private-network, localhost, and credential-bearing URLs → `UNKNOWN`, provider not called. "No record" is `UNKNOWN`/`NO_THREAT_DETECTED`, never "safe". Query strings are redacted before any provider call. The backend never fetches the URL.

### `GET /v1/threat-feed?since=<version>` — scope `feed:read`, 30/min

`{"version", "expiresAt", "add": [{"indicatorId", "target", "scope", "verdict", "dnrCondition": {"requestDomains": [...]}}], "revoke": [{"indicatorId"}]}`. `Cache-Control: max-age=300`. Only reviewer-approved indicators appear.

### Extension sessions

| Method | Path | Auth | Body → Response |
|---|---|---|---|
| POST | `/v1/extension/session` | user only, 20/hour | `{label?, scopes?}` → 201 `{sessionId, token, tokenExpiresAt, sessionExpiresAt, scopes}` (≤5 live sessions; oldest revoked) |
| POST | `/v1/extension/refresh` | extension token | → `{token, tokenExpiresAt}` |
| POST | `/v1/extension/revoke` | extension token (own session) or user token (`{sessionId}`) | → 204 |

### Extension integration notes (MV3 / WXT)

- Store the extension token in `chrome.storage.session` (not `local`); refresh before expiry; re-pair from the dashboard if refresh returns 401.
- Sync the feed into `declarativeNetRequest` dynamic rules using `dnrCondition`; `BLOCK` indicators become block/redirect-to-warning rules, everything else is advisory.
- Call `/v1/url/check` from the service worker on `webNavigation.onBeforeNavigate` for top-frame navigations and show a warning page for `WARN`/`BLOCK`. Fail open (allow + "could not check") on timeout — never treat a timeout as safe or as malicious.
- Limitations to state in the UI: DNR rules act only on indicators already in the feed; `url/check` runs in parallel with navigation, so a page may begin loading before the verdict arrives; redirects and pages opened by other extensions or apps may not be intercepted. The extension cannot prevent every malicious page from loading.
- Send only the URL being navigated to. Do not upload browsing history.

## Intelligence (user only)

| Method | Path | Notes |
|---|---|---|
| GET | `/v1/campaigns` | Campaigns visible to the caller |
| GET | `/v1/campaigns/{id}` | Campaign detail |
| GET | `/v1/campaigns/{id}/graph` | React Flow `{nodes, edges, metadata}`; ≤2 hops, ≤50 nodes; others' reports appear as "Redacted report" |
| POST | `/v1/patterns/search` | `{text, category?, limit?, consent}` → verified patterns with source; 30/min |
| POST | `/v1/review/indicators/{indicatorId}` | reviewer/admin; `{decision: approve|reject|revoke, notes?}` |
| POST | `/v1/review/edges/{edgeId}` | reviewer/admin; `{decision: approve|reject|remove, notes?}` |

## Privacy and identity (user only, 60/min)

| Method | Path | Body → Response |
|---|---|---|
| POST | `/v1/privacy/analyze` | `{text}` → `{detectedTypes, redactedCount, entities (type + position), redactedPreview, engine, limitations}`; raw values are not echoed |
| POST | `/v1/privacy/redact` | `{text}` → `{redactedText, detectedTypes, redactedCount}` |
| POST | `/v1/identity/analyze` | `{text?, claimedOrganization?, senderEmail?, links?}` → `CONSISTENT | MISMATCH_DETECTED | INSUFFICIENT_EVIDENCE` with findings |

## Incident response (user only)

| Method | Path | Notes |
|---|---|---|
| POST | `/v1/incidents` | `{scanId?, scenarios[], language?, timeline[{at, description}]}` → 201 with `plan` (localized steps, official resources such as 1930 and cybercrime.gov.in, evidence checklist, limits). 30/hour. Timeline text is redacted. |
| GET / PATCH / DELETE | `/v1/incidents/{id}` | Owner only |
| POST | `/v1/incidents/export` | `{incidentId}` → `application/pdf`; URLs defanged, no hyperlinks; 10/min |

The plan never guarantees recovery and never files complaints or contacts anyone on the user's behalf.

## Internal endpoints (not for clients)

| Where | Path | Purpose |
|---|---|---|
| FastAPI | `POST /internal/jobs` | Signed job dispatch from Convex; 202, duplicate-safe |
| Convex site | `POST /internal/call` | Signed allow-listed ops from FastAPI (`{op, args}` → `{result}`) |
| Convex site | `POST /internal/events` | Signed job callbacks (`scans.heartbeat`, `scans.recordEvent`, `scans.complete`, `scans.fail`) |

Headers: `x-fraudx-timestamp` (unix seconds), `x-fraudx-nonce` (32 hex), `x-fraudx-signature` = hex HMAC-SHA256(`INTERNAL_SIGNING_SECRET`, `timestamp.nonce.body`).
