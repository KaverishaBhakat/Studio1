# FRAUDX backend security

This describes the controls implemented in `backend/` and their known limits. It is not a compliance certification; FRAUDX does not claim conformance with any regulation or standard.

## Assets and threats

| Asset | Main threats | Controls |
|---|---|---|
| Users' submitted messages/screenshots (may contain OTPs, cards, Aadhaar…) | storage or logging of secrets, disclosure to other users, disclosure to AI providers | Redaction before persistence; consent-gated AI/image sharing; owner-scoped queries returning `NOT_FOUND`; scrubbed JSON logs; retention crons |
| API keys (Gemini, Safe Browsing, VirusTotal), internal secrets | exposure to browser/extension, commits | Keys only in FastAPI env; `.env` gitignored; `.env.example` empty; config validation |
| Threat feed / blocking decisions | feed poisoning, AI-driven false blocks | AI and scans can only *propose* (pending); reviewer approval required; BLOCK only from reviewed indicators or fresh provider listings |
| Internal job pipeline | forged callbacks, replay, late/stale writes, duplicate jobs | HMAC + timestamp + single-use nonce; op allow-list; attempt numbers; terminal-state checks; idempotent event keys; job dedupe |
| Backend network position | SSRF via URL checks | Backend never fetches submitted URLs; private/loopback/link-local/credentialed URLs are ineligible for provider lookup; storage downloads restricted to the Convex host |
| Service availability | upload bombs, oversized bodies, floods | Body cap (`MAX_UPLOAD_SIZE_MB` + 256 KB), magic-byte sniffing, pixel/dimension limits, decompression-bomb guard, rate limits, bounded job backlog, per-call timeouts |
| Campaign graph | linking/accusing innocent people, cross-user leakage | ≥2 independent signals for a strong link; links inferred until reviewed; official domains excluded; other users' reports shown only as "Redacted report" with no ids or evidence |

## Controls (with where they are tested)

**Authentication & authorization**
- Convex Auth JWTs verified locally (ES256, audience, issuer, expiry via JWKS) then resolved through `users:me`, so revoked sessions fail. Tests: `test_integration_live.py::test_auth_rejects_forged_and_missing_tokens`.
- Extension tokens: HMAC-signed, 15-minute expiry, scope ∩ session scopes, live session check (≤15 s cache), max 5 sessions/user. Tests: `test_api_security.py` (scopes, tamper, expiry, escalation, revocation), live lifecycle test.
- Every resource read/write is owner-checked in Convex; other users' resources return `NOT_FOUND`. Tests: unit + live cross-user tests (FastAPI and direct Convex queries).
- Reviewer/admin roles are set only by an admin or via `npx convex run users:setRoleInternal` (deployment access). A user cannot approve indicators (live test).

**Internal signing**
- `HMAC-SHA256(secret, timestamp.nonce.body)`, max age 300 s, constant-time compare, nonce single-use (Convex table for FastAPI→Convex; in-process cache for Convex→FastAPI). Signed requests can only call allow-listed ops. Tests: `test_signing.py`, `test_api_security.py`, live replay/bad-signature/unknown-op tests.

**Privacy**
- Presidio (spaCy `en_core_web_sm`) + custom recognizers; redaction happens in FastAPI before Convex or Gemini see the text. Raw OTP never reaches Convex (live test). Gemini receives redacted text only with `consent.externalAi`; images only with `consent.externalImage` (sensitive regions in images cannot be masked).
- Logs: JSON, scrubbed for bearer tokens, JWTs, extension tokens, API keys, `key=value` secrets and long digit runs; request bodies are not logged.

**AI safety**
- Untrusted input is wrapped in delimiters with system rules that it is data, not instructions; structured output schemas; one repair attempt.
- AI findings must quote text present in the input (else dropped). The critic rejects safety claims, fabricated citations, unsupported URLs/phones, overconfidence, unsafe advice and leaked values. Prompt-injection test: `test_workflow.py::test_prompt_injection_cannot_force_safe_verdict`.
- AI never blocks and never approves indicators.

**Errors**
- Single error envelope; unhandled errors return `INTERNAL_ERROR` with a request id. Convex HTTP actions map known errors and hide others. `/docs` and `/openapi.json` are disabled in production (verified in a production-mode smoke run).

**Output safety**
- PDFs defang URLs (`hxxp`, `[.]`) and contain no link annotations (tested). API responses never render suspicious URLs as links; clients must not either.

## Reputation provider terms (checked December 2026)

- **Google Safe Browsing Lookup API v4** is for non-commercial use; commercial use requires Google Web Risk. Warnings must not state that a page is certainly unsafe, must attribute Google, and cached results must not be used beyond the allowed freshness (FRAUDX caps cache at 30 minutes). Sources: https://developers.google.com/safe-browsing/v4/usage-limits, https://developers.google.com/safe-browsing/terms
- **VirusTotal Public API** is non-commercial and limited (4 requests/min, 500/day); commercial use needs a premium licence. Source: https://docs.virustotal.com/reference/public-vs-premium-api

Choose and license a provider before any commercial deployment. Web Risk is **not implemented**.

## Known gaps and residual risks

- **Single instance only.** The Convex→FastAPI nonce cache, the FastAPI rate limiter and the job queue are in-process. With several instances, replay protection for `/internal/jobs` and rate limits weaken, and a restart clears them (a replayed job within 300 s after a restart could re-run analysis for a non-terminal scan; Convex still rejects stale or late writes).
- Chunked request bodies over the cap are cut off and rejected as `400 HTTP_ERROR` rather than `413` (memory stays bounded).
- `en_core_web_sm` has weaker person-name recall than larger models; names are only detected in Latin script. Redaction is best effort and documented as such in responses (`limitations`).
- Convex Auth access tokens are verified for 30 s from a cache; a revoked dashboard session can keep working for up to that long on FastAPI.
- Username/password is the only sign-in method enabled. Password reset by email and Google OAuth need Resend / Google credentials (see DEPLOYMENT.md) and are not configured.
- The official-domain reference is hand-compiled and must be verified before production.
- No automated dependency or container vulnerability scanning is set up.
- The browser extension itself is not implemented in this repo; its controls are described as a contract only.

## Reporting

Report vulnerabilities privately to the project maintainers; do not open public issues containing exploit details or real victim data.
