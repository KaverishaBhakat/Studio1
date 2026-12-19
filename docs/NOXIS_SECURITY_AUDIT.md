# NOXIS: Security Audit

Scope: all three products and the links between them. I audited the code, then confirmed each item with live tests where possible. No secret values were printed during the audit. Credentials are referred to by variable name and file location only.

## Secrets

| Check | Result |
|---|---|
| Sensitive values in tracked or untracked repo files, `frontend/.next/static`, `extension/dist`, `extension/dist-e2e` | none found (`scripts/secret-scan.py`, 5 variables checked) |
| Env files gitignored | yes: `backend/ai/.env`, `backend/.env.local`, `frontend/.env.local`, `extension/.env.local` |
| Env files ever committed | no (`git log --all` on each path) |
| Extension bundle contains signing secrets or API keys | no (S01 asserts this on every run) |
| Secrets passed on the command line | no. Scripts pipe secrets to `convex env set` via stdin. |
| Exposed credentials needing rotation | none found. Rotation is not needed on current evidence. |

**Observation.** `backend/.env.local` duplicates every Core secret but only needs the Convex deployment pointer. Trimming it is recommended. I did not change it.

## Authentication and authorization

See [NOXIS_AUTHENTICATION_AUDIT.md](NOXIS_AUTHENTICATION_AUDIT.md). In short:
- Convex Auth JWTs are verified server-side.
- User IDs are never taken from the client.
- Other users' resources return 404.
- Extension tokens are scoped and revocable, with PKCE pairing.
- HMAC with replay protection guards service-to-service calls.

## Web and API

| Area | Status | Notes |
|---|---|---|
| CORS | PASS | exact origins from `ALLOWED_ORIGINS`, no wildcard. Preflight from `https://evil.example` gets no `Access-Control-Allow-Origin` (J10). |
| XSS | PASS (code review) | no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `new Function` in `frontend/src` or `extension/src`. React escaping throughout. |
| Clickjacking | FIXED | NOXIS Web had no frame protection, so the pairing-approval page could be framed. Added `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` in `frontend/next.config.ts`. Core already sent `DENY`. |
| Open redirect | PASS | login `next` accepts same-origin relative paths only (J01) |
| SSRF | PASS | Only `POST /v1/url/deep-scan` fetches a submitted URL, and only when a signed-in user asks. `safe_fetch.py` resolves DNS itself and connects to the vetted IP (no DNS rebinding); every redirect hop is re-checked; only public IPs, ports 80/443 and http(s); GET only, no cookies, no environment proxies, 6 redirects, 1.5 MB, 14 s. Nothing on the page is executed. Private hosts and credentials-in-URL are never fetched (`test_fetch_blocks_internal_destinations`, `test_private_host_is_not_fetched`, S05b). Other endpoints still never fetch. |
| Sensitive data in URLs | PASS | no tokens in URLs. The pairing challenge in `?pair=` is a public PKCE value. Extension history and the warning page strip query strings. |
| Upload handling | PASS | type allow-list (PNG/JPEG/WebP), 5 MB and pixel limits, re-encoded server-side, raw uploads deleted after 24 h |
| Prompt injection | PASS (unit tests) | user text is passed as untrusted data with a fixed system instruction. Outputs are schema-validated, and AI summaries are rejected unless grounded in verified findings (`test_workflow.py`). |
| AI cannot block on its own | PASS | enforcement comes only from reviewed indicators and provider verdicts (S07; the policy is in code) |
| Unavailable evidence is never treated as safe | PASS | J10, S02, S10, quota tests |
| Security headers (Core) | PASS | `nosniff`, `no-referrer`, `DENY`, `no-store` |
| Rate limits | PASS | Convex-stored limits on pairing and creation endpoints, IP limit on `/v1/extension/pair`, Convex Auth sign-in limiter |

## Privacy

- Text is redacted (Presidio plus custom recognisers for OTP, password, card, Aadhaar, UPI and secrets) before storage and before any AI call.
- External AI requires explicit consent for each scan. Images go to Gemini only with a separate consent, because they can't be redacted.
- Veil (`/v1/privacy/*`) persists nothing (journey test).
- Retention: raw uploads 24 h, scans 30 days (crons).

## Extension

| Check | Result |
|---|---|
| Blocking implemented with DNR, not overlays | yes (S06, S07) |
| Warning page reason taken from trusted state, not URL text | yes |
| Content-script message allow-list | yes. Only `CHECK_LINK`, `GET_LINK_POLICY` and `PAIRING_CODE_RECEIVED`. |
| Pairing bridge accepts the configured dashboard origin only, with a matching challenge | yes (S04) |
| Token never sent to a different backend | yes (S10) |
| Extension CSP | `script-src 'self'; object-src 'self'` |
| Web-accessible resources | `warning.html`, `assets/*` only |

## External services

- VirusTotal: report lookup only. Nothing is ever submitted, only full investigations use it, and it's capped by the 4/min and 500/day quota guard. Credentials, private URLs and tokens are never sent (ineligible URLs never reach a provider).
- Only the Safe Browsing test fixture and reserved `.test` domains are used in tests. No live malicious site was visited. The deep-scan tests fetch only example.com and Google's harmless Safe Browsing test page.
- Deep scan sends the visible text of the fetched public page (Presidio-redacted, max 12k characters) to Gemini, which treats it as untrusted data. The AI view can move the score by at most +20/−15 and can never produce "dangerous" on its own. Quotes it returns are dropped unless they occur in the page.
- RDAP lookups go to rdap.org with the registrable domain only.

## Open items

| # | Severity | Item |
|---|---|---|
| S1 | Medium | No script CSP on NOXIS Web. A nonce-based CSP needs Next middleware. Recommended before production. |
| S2 | Medium | Web tokens are in `localStorage`, so XSS on the origin could read them. Mitigated by short-lived access tokens and no unsafe HTML sinks. |
| S3 | Low | No MFA or password reset |
| S4 | Low | Public provider APIs (Safe Browsing Lookup, VirusTotal public) are non-commercial only. Switch before commercial use. |
| S5 | Low | Deep scan reveals the server's IP to the scanned site. Run Core behind an egress proxy or NAT in production. |
| S5 | Info | `backend/.env.local` duplicates secrets (see above) |
