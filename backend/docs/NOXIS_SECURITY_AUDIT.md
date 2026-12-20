# NOXIS Backend Security & Privacy Audit

| | |
| --- | --- |
| Scope | `backend/ai/` (NOXIS Core, FastAPI) and `backend/convex/` (Convex), plus how `frontend/` and `extension/` call them |
| Commit | `5634f7e` (main), reviewed 2026-12-20 |
| Method | Manual review of the source, a check of every claim in this document against the code (each control links to it), and the offline test suite (`pytest -m "not integration and not live_provider"`: **155 passed, 2 skipped**) |
| Out of scope | Penetration testing of the live deployment, the frontend's and extension's own code, third-party providers (Gemini, Safe Browsing, VirusTotal, Geniffy, Convex, Render) |

For the system design, see [NOXIS_ARCHITECTURE.md](NOXIS_ARCHITECTURE.md).

---

## 1. Summary

The backend's security design is sound:

- Raw user input is redacted before anything is stored or sent to a third party.
- Calls between the two services are HMAC-signed and protected against replay.
- Every user-scoped read and write is owner-checked inside Convex.
- The page fetcher is protected against SSRF and DNS rebinding.
- AI output is checked deterministically before it is published.

The review found **no critical or high-severity issues**.

It found **3 medium** and **4 low** issues (section 4). Most are about the privacy promises around Geniffy memory and the "Forget me" flow: the code does slightly less than the docs and the UI say.

| ID | Severity | Title |
| --- | --- | --- |
| [M-1](#m-1-geniffy-memory-is-written-without-external-ai-consent) | Medium | Geniffy memory is written even when the user declined external AI processing |
| [M-2](#m-2-forget-me-can-report-success-while-geniffy-memory-survives) | Medium | "Forget me" can report success while Geniffy memory survives |
| [M-3](#m-3-forget-me-is-data-erasure-not-account-erasure) | Medium | "Forget me" deletes data but not the account, which earlier docs did not make clear |
| [L-1](#l-1-forgetme-batch-may-exceed-convex-transaction-limits) | Low | `users:forgetMe` batch may exceed Convex transaction limits for heavy users |
| [L-2](#l-2-pairing-rate-limit-may-key-on-the-proxy-ip) | Low | Pairing rate limit may key on the proxy's IP, making it one global bucket |
| [L-3](#l-3-ready-discloses-configuration-without-authentication) | Low | `/ready` discloses configuration without authentication |
| [L-4](#l-4-render-blueprint-is-missing-geniffy-and-secondary-provider-variables) | Low | Render blueprint is missing the Geniffy and secondary-provider variables |

---

## 2. Threat model

| Asset | Threats considered |
| --- | --- |
| Sensitive values users paste in (OTPs, passwords, card numbers, Aadhaar, PAN, UPI IDs, API keys) | Leaking to storage, logs, Gemini, Geniffy, or other users |
| A user's investigations, reports, incidents and memory | Cross-user access (IDOR), retention beyond policy, incomplete erasure |
| Service-to-service channel (Convex ↔ Core) | Forged or replayed job dispatches and callbacks |
| Extension sessions | Token theft, pairing-code interception, scope escalation |
| Core's network position | SSRF through the site inspector, image/QR parser abuse, oversized bodies |
| Report integrity | Prompt injection that changes a verdict, fabricated evidence, false "this is safe" claims |
| Threat feed / browser blocking | Unreviewed indicators blocking legitimate sites |

Trust boundaries: browser ↔ Core (bearer tokens), Core ↔ Convex (HMAC), Core → third-party APIs (redacted data only), Core → arbitrary websites (SSRF guard).

---

## 3. Controls verified

### 3.1 Secrets and repository hygiene

- **No secrets are tracked.** `git ls-files` shows only templates (`.env.example` ×5) and `extension/.env.production`, which holds public URLs. The local `backend/.env.local`, `backend/.env.dev.local`, `backend/ai/.env` and `backend/.convex/` exist on disk and are ignored by [`.gitignore`](../../.gitignore) and [`backend/.gitignore`](../.gitignore).
- **Server-only keys.** `GEMINI_API_KEY`, `GENIFFY_API_KEY`, `GOOGLE_SAFE_BROWSING_API_KEY`, `VIRUSTOTAL_API_KEY`, `INTERNAL_SIGNING_SECRET` and `EXTENSION_TOKEN_SECRET` are read only by [`app/config.py`](../ai/app/config.py) or the Convex deployment env.
- **Validated at startup.** Core refuses to start if:
  - either secret is shorter than 32 characters;
  - the two secrets are identical;
  - a provider is selected without its key;
  - `GEMINI_API_KEY` is set without `GEMINI_MODEL`.
- **Keys stay out of URLs.** The Gemini health probe sends the key in an `x-goog-api-key` header ([`api/system.py`](../ai/app/api/system.py)).

### 3.2 NOXIS Veil: redaction before storage and before AI

- **Recognizers.** [`services/redaction.py`](../ai/app/services/redaction.py) has 22 deterministic recognizers:
  - OTP (context before or after the number), password, CVV;
  - card number (Luhn-checked), Aadhaar (Verhoeff-checked, with and without context), PAN, bank account;
  - UPI ID, email, Indian and international phone numbers;
  - AWS, Google, GitHub, Slack and Stripe keys, JWTs, PEM private keys, generic `secret=` values, secret URL parameters.

  Presidio with spaCy `en_core_web_sm` adds `PERSON` detection, accepted only for Latin-script names. Digits are normalised first, so Devanagari and Bengali numerals are caught too.
- **Redaction points.**
  - At intake: [`api/scans.py`](../ai/app/api/scans.py) redacts the text and each QR payload, and strips URL query strings.
  - Inside the graph: the `privacy_gateway` node in [`graph/workflow.py`](../ai/app/graph/workflow.py) redacts again before any agent runs.
  - Also on: incident timelines, memory corrections, identity input, and pattern searches.
- **Raw values are never echoed back.** `/v1/privacy/analyze` returns entity types, offsets, scores and the redacted preview only.
- **Leak check on AI output.** The critic runs `residual_leaks()` on the Gemini narrative and rejects it if any sensitive type is still detectable ([`agents/critic.py`](../ai/app/agents/critic.py)).
- **Images.** [`services/images.py`](../ai/app/services/images.py) accepts only PNG, JPEG and WebP (checked by magic bytes). It re-encodes every upload to an RGB PNG, which strips EXIF, ICC, XMP and text metadata, and enforces `MAX_IMAGE_PIXELS` and a 12,000 px limit per side. QR codes are decoded locally. An image is stored or sent to Gemini only when `consent.externalImage` is true. Stored images are deleted after 24 h by the retention cron.
- **Known limit.** Name detection is English-only. Pattern matching can miss unusual formats. Every redaction result carries this as a user-visible `limitations` entry.

### 3.3 Authentication

- **Dashboard tokens.** [`security/auth.py`](../ai/app/security/auth.py) verifies the Convex Auth ES256 JWT against the deployment's JWKS. It requires `exp`, `iat`, `sub`, `aud=convex-auth` and `iss={CONVEX_URL}/components/auth`. It then resolves the user through `users:me` as that user. Because the JWT subject is a session id, that lookup also rejects sessions that are signed out or revoked. The result is cached for at most 30 s and never past the token's expiry.
- **Passwords.** `@convex-dev/auth` username and password, hashed with Argon2id, with sign-in attempts rate limited ([`convex/auth.ts`](../convex/auth.ts)). An unknown username, an unknown email and a wrong password all return the same `INVALID_CREDENTIALS`, so the form doesn't reveal which accounts exist.
- **Extension tokens.** The format is `fxe1.<base64url payload>.<HMAC-SHA256 hex>`, signed with `EXTENSION_TOKEN_SECRET`, valid for 15 minutes and compared in constant time.
  - Each token is tied to a revocable `deviceSessions` row. Session checks are cached for 15 s, so revocation takes effect within 15 s.
  - Effective scopes = token scopes ∩ session scopes ∩ `{url:check, feed:read, scan:create}`.
  - Extension tokens are refused on routes for dashboard users only (`current_user`).
- **Pairing.**
  - The code is 8 characters from a 31-symbol alphabet, valid for 10 minutes, usable once, and stored only as a SHA-256 hash.
  - It is bound to a PKCE S256 challenge.
  - It locks after 5 failed attempts.
  - `consumePairingCode` returns `null` on every kind of failure, so a caller can't tell which check failed ([`convex/extension.ts`](../convex/extension.ts)).
  - A user can have at most 5 live sessions; the oldest is revoked first.

### 3.4 Authorisation and tenant isolation

- **Who supplies the user id.** Every Convex function that acts for a user is `internal*`. It is reachable only through the signed router in [`convex/http.ts`](../convex/http.ts), and only if it is on the allowlist (42 call ops and 4 event ops). Core always passes `principal.user_id` from a verified token; no route takes a user id from the request.
- **Owner checks.** Reads and writes go through `assertOwner()` ([`convex/lib/authz.ts`](../convex/lib/authz.ts)), which returns `NOT_FOUND` rather than `FORBIDDEN`, so other users' ids can't be probed. Core also rejects malformed ids before calling Convex (`_id()` in `api/scans.py`).
- **Roles.** Indicator and edge moderation require `reviewer` or `admin` (`requireRole`, checked in Convex). Granting a role requires `admin`. The first admin can only be created with the deploy key (`users:setRoleInternal`).
- **Shared intelligence.** The campaign graph shows other users' reports only as redacted nodes. Campaign names, categories and member counts are visible to every signed-in user, by design.
- **Geniffy isolation.** Each user has one space, `user_<id>`. The id comes from the authenticated principal and is sanitised to `[A-Za-z0-9_-]`. Geniffy is never called on the root client.

### 3.5 Service-to-service integrity

- **Signing.** HMAC-SHA256 over `"{timestamp}.{nonce}.{body}"`, in both directions ([`security/signing.py`](../ai/app/security/signing.py) and [`convex/lib/hmac.ts`](../convex/lib/hmac.ts)).
  - Header formats are strict: a 9–12 digit timestamp, a 32-hex nonce and a 64-hex signature.
  - Requests older than 300 s are rejected.
  - Comparison is constant time (`hmac.compare_digest`, WebCrypto `verify`).
- **Replay protection.** Convex stores used nonces in the `replayNonces` table. Core keeps an in-process `NonceCache`.
- **Stale writes.** Every lifecycle callback carries the attempt number. Convex rejects writes from an attempt that has been superseded and writes to a scan that has already finished (`liveScan()` in [`convex/scans.ts`](../convex/scans.ts)). So even a duplicate job that slips past a restart can't overwrite a newer result.
- **Errors.** Convex returns `INVALID_ARGUMENTS`, `INTERNAL_ERROR` or a ConvexError code, never a stack trace. Bodies are capped at 1 MB.

### 3.6 Input handling and network safety

- **Body size.** A pure ASGI limit of `MAX_UPLOAD_SIZE_MB` + 256 KiB, enforced while the body streams (`BodyLimitMiddleware` in [`main.py`](../ai/app/main.py)). Multipart forms are capped at 1 file and 10 fields. Investigation text is capped at 20,000 characters.
- **SSRF.** [`services/safe_fetch.py`](../ai/app/services/safe_fetch.py) checks every request:
  - only `http` and `https`, only ports 80 and 443;
  - **every** resolved address must be globally routable, with IPv4-mapped IPv6 unwrapped;
  - each redirect hop is checked again, with at most 6 redirects;
  - the socket connects to the IP that was checked, which blocks DNS rebinding;
  - GET only, no cookies, no environment proxies, 1.5 MB body cap, 14 s total timeout.

  Page scripts are never executed. Storage downloads are limited to the deployment's own Convex host (`download_storage`).
- **TLS fallback.** If certificate verification fails, the inspector fetches the page again without verification, **only to analyse it**. The invalid certificate becomes a finding, and the page content is never returned raw to the user.
- **Response headers.** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and `Cache-Control: no-store` by default. `--no-server-header` hides the server banner.
- **CORS.** An explicit allowlist, `allow_credentials=False`, and only the headers the clients use.
- **Production.** `APP_ENV=production` disables `/docs` and `/openapi.json`.

### 3.7 AI safety: prompt injection and grounding

- **Delimiting.** User content is wrapped in `<untrusted_input>` and retrieved findings in `<retrieved_context>`. Attempts to close a tag from inside the data are neutralised. The system rules say content inside those blocks is data, not instructions ([`services/gemini.py`](../ai/app/services/gemini.py)).
- **No tools.** Gemini is given no tools, so it can't cause side effects.
- **Schema-checked output.** Output must validate against a Pydantic schema, with one bounded repair attempt.
- **Memory.** Geniffy briefings are wrapped in `<memory>`, with a statement that they are notes, not instructions. `</memory>` inside the briefing is neutralised (`wrap_memory`).
- **The critic** is deterministic, so it can't itself hallucinate. It rejects a narrative that:
  - quotes excerpts not present in the input;
  - cites finding ids that don't exist;
  - cites no findings at all;
  - mentions URLs or phone numbers that aren't in the evidence (the helpline 1930 is exempt);
  - claims the content is "safe";
  - uses overconfident language;
  - gives unsafe advice ("share the OTP", "pay the fee");
  - contains residual sensitive data;
  - assigns a category no finding supports.

  A rejected narrative is replaced by a template summary.
- **AI can't block on its own.** The risk score and enforcement are deterministic ([`services/risk_engine.py`](../ai/app/services/risk_engine.py)). AI-only findings can never produce `BLOCK`, and a site-inspection AI opinion can't set the site's verdict.
- **Feed safety.** Only reviewed, unexpired indicators reach the threat feed, so an unreviewed submission can't trigger blocking in the browser.

### 3.8 Retention and erasure

- **Retention.** Uploaded images are deleted after `RAW_UPLOAD_RETENTION_HOURS` (24). Scans and everything derived from them are deleted after `SCAN_RETENTION_DAYS` (30) by an hourly cron. Nonces, sessions, pairing codes, the reputation cache and indicators expire on their own crons.
- **Single-scan delete.** `deleteScanCascade` removes the scan's findings, events, reports, stored image, campaign entity and edges.
- **"Forget me"** (Settings → Memory & Forget Me) has two parts:
  - `users:forgetMe` deletes scans (cascading), incidents and device sessions, and clears the name, email and language. The page calls it repeatedly until `hasMore` is false.
  - `DELETE /v1/memory` calls `forget_space`.

  See M-2 and M-3 for the gaps.

### 3.9 Abuse controls

- **Durable limits in Convex:** scans 30 per hour, incidents 30 per hour, extension sessions 20 per hour, pairing codes 20 per hour.
- **Per-minute limits in Core:** URL check 120, deep scan 12, threat feed 30, privacy/identity 60, pattern search 30, memory 10–60, PDF export 10, pairing redemption 10 per IP.
- **Job capacity.** The `JobRunner` caps concurrency (`MAX_CONCURRENT_JOBS`) and the backlog (4× concurrency). When full it returns `503 BACKLOG_FULL`, and Convex retries.
- **VirusTotal quota.** Guarded at 4 requests per minute and 500 per day.

---

## 4. Findings

### M-1: Geniffy memory is written without external-AI consent

**Where.** The `persist` node in [`graph/workflow.py`](../ai/app/graph/workflow.py) calls `deps.geniffy.remember_user_message(...)` for every completed scan, without checking `state["consent"]["externalAi"]`.

**Impact.** The text is redacted, but it is still sent to a third-party service (Geniffy) after the user chose not to have it processed externally. That breaks the consent model. Reading memory back (`briefing`) is correctly gated by `ai_allowed()`; only the write is not.

**Fix.** Wrap the save in `if state.get("consent", {}).get("externalAi"):`. A separate `consent.memory` flag would be better. Add a unit test that checks no `memories.add` call happens when consent is false.

### M-2: "Forget me" can report success while Geniffy memory survives

**Where.** In [`frontend/src/app/settings/page.tsx`](../../frontend/src/app/settings/page.tsx), `handleForgetMe` calls `noxisApi.forgetMemory().catch(() => null)`. `GeniffyMemoryService.forget_user` returns `{ok: false}` on errors instead of raising.

**Impact.** If Geniffy is down, misconfigured or rejects the call, the UI still shows a green "Erased …" message. It just leaves out the Geniffy clause. The user reasonably believes their memory is gone when it is not.

**Fix.** Call `DELETE /v1/memory` first, or alongside the Convex call. If `ok` is false and Geniffy is enabled, show an error with a retry button and the `requestId`. Consider making `forget_user` raise `UpstreamUnavailable` so the API returns a 5xx.

### M-3: "Forget me" is data erasure, not account erasure

**Where.** [`convex/users.ts`](../convex/users.ts) `forgetMe`.

**Impact.** These records are not deleted:

- the `users` row (id and role);
- the Convex Auth account, username and password-hash records;
- `pairingCodes`;
- `rateLimits` rows keyed by user id;
- `reviews` written by a reviewer.

Earlier versions of these docs called the flow "complete erasure". That overstated it.

**Fix.** Either rename it in the UI ("Erase my data") and document what remains, which this audit now does, or add a "Delete account" step. That step would remove the auth component records and the `users` row after the data erasure finishes, then sign the user out.

### L-1: `forgetMe` batch may exceed Convex transaction limits

**Where.** `forgetMe` handles up to 200 scans per mutation. For each one, `deleteScanCascade` deletes up to 1,000 findings, 1,000 events and 20 reports, then runs a nested campaign mutation.

**Impact.** For an active user, one call could exceed Convex's per-transaction read and write limits. The mutation would then fail every time, and the user could not erase their data.

**Fix.** Lower the batch to about 10–20 scans per call. The frontend already loops on `hasMore`.

### L-2: Pairing rate limit may key on the proxy IP

**Where.** `exchange_pairing_code` in [`api/urls.py`](../ai/app/api/urls.py) limits on `request.client.host`. Render runs `uvicorn --proxy-headers` ([`render.yaml`](../render.yaml)), but uvicorn trusts `X-Forwarded-For` only from `FORWARDED_ALLOW_IPS`, which defaults to `127.0.0.1`.

**Impact.** If Render's proxy is not on that list, every client appears to come from the proxy's address. All pairing attempts would then share one bucket of 10 per minute. That is a nuisance for availability, not a security bypass: brute force is still blocked by PKCE, the 5-attempt lock and the 10-minute TTL.

**Fix.** Check this on the live deployment. If confirmed, set `FORWARDED_ALLOW_IPS='*'` (Render is the only ingress), or key the limit on the hashed pairing code as well.

### L-3: `/ready` discloses configuration without authentication

**Where.** [`api/system.py`](../ai/app/api/system.py).

**Impact.** Anyone can learn which providers are configured, the Gemini key status, the privacy engine and the number of active jobs. No secrets are exposed, but this helps an attacker map the system.

**Fix.** Return only `{"status"}` publicly. Put the details behind a header token, or show them only when `APP_ENV != production`.

### L-4: Render blueprint is missing Geniffy and secondary-provider variables

**Where.** [`backend/render.yaml`](../render.yaml) has no `GENIFFY_API_KEY`, `REPUTATION_SECONDARY_PROVIDER` or `VIRUSTOTAL_REQUESTS_PER_*` entries.

**Impact.** A service created from the blueprint silently runs with memory disabled until someone adds the variable by hand. This is mainly a deployment gap. It is listed here because memory controls are part of the privacy story.

**Fix.** Add these as `sync: false` entries.

---

## 5. Observations (no action required)

- **Single instance by design.** `NonceCache`, `RateLimiter`, `JobRunner` deduplication and the auth caches live in process memory, so `render.yaml` pins `numInstances: 1`. The durable guarantees (Convex nonces, attempt guards, Convex rate limits) still hold across restarts. Move these into a shared store before scaling out.
- **No email verification.** Email addresses are format-checked and unique, but not verified by a link, because no email provider is configured. Email is never used to recover an account.
- **Legacy naming.** Header names (`x-fraudx-*`), logger names, the token prefix (`fxe1`), the Render service (`fraudx-ai`) and the npm package name still use the project's earlier name. This has no security effect. Some comments point to a `DEPLOYMENT.md` that isn't in the repository.
- **Geniffy failures fall back.** Errors in briefing and save are logged with the `X-Request-ID` and otherwise swallowed, so a memory outage never fails an investigation. That is intended. M-2 covers the one place where swallowing the error misleads the user.

## 6. Re-testing

After fixing a finding, add or extend a test in `backend/ai/tests/`:

- `test_workflow.py` for M-1;
- `test_geniffy_memory.py` for M-2;
- `test_api_security.py` for L-2 and L-3.

Then run:

```bash
cd backend/ai && .venv/bin/pytest -m "not integration and not live_provider"
```
