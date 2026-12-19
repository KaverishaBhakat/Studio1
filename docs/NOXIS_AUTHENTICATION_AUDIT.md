# NOXIS: Authentication Audit

Scope: web sign-in, API authorization, extension pairing and tokens, service-to-service signing. Verified by live tests, not by reading code alone.

## Summary

| Area | Status | Evidence |
|---|---|---|
| Sign-up with full name, username, email, password; sign-in with username or email | PASS | J01, `test_auth_live.py` |
| Duplicate email / username, invalid email, empty name rejected; failed sign-up leaves nothing behind | PASS | `test_auth_live.py` |
| Unknown username/email indistinguishable from wrong password | PASS | `test_auth_live.py` |
| Wrong password rejected; no session stored | PASS | J01 |
| Per-account sign-in rate limit (Convex Auth) | PASS (observed) | repeated sign-ins returned `RATE_LIMITED`. The tests now reuse one session. |
| Protected routes redirect to `/login?next=` | PASS | J01 |
| Open-redirect protection on `next` | PASS | J01 (`next=https://evil.example/` lands on `/dashboard`) |
| API ignores client-supplied user IDs | PASS | cross-user 404s on scans, incidents and devices (`test_journeys_live`, pairing tests) |
| Extension tokens cannot reach user-only endpoints | PASS | 403 on `/v1/campaigns` and `/v1/extension/pairing` |
| Pairing: single use, expiry, PKCE, wrong verifier rejected | PASS | `test_extension_pairing_full_lifecycle`, S03 |
| Forged pairing message from a page | PASS (ignored) | S04 |
| Device revocation takes effect | PASS | S09 (old token gets 401 `SESSION_REVOKED`) |
| Service-to-service HMAC with replay protection | PASS | integration suite (`already_terminal`, replay → 409) |
| Mock or local-only auth removed | DONE | `frontend/src/lib/session.ts` (fake session) deleted |

## Design

**Web.** Sign-up (`auth:signUp`) validates name and email (lower-cased, unique by index), then creates the account through Convex Auth's username + password method (Argon2id, rate limits) and stores the profile in the same transaction. Sign-in (`auth:signIn`) resolves an email to its account server-side. Email addresses are **not verified** by link: that needs Convex Auth's email + password method with Resend and a sending domain, recommended before production. Convex Auth issues an ES256 access JWT (about 60 s) and a rotating refresh token. `auth.ts` refreshes 15 s before expiry, one refresh at a time per tab. Tokens are stored in `localStorage` under `noxis_auth_v1`. This is the same choice as Convex Auth's React client, so sessions work in tabs that NOXIS Shield opens. Sign-out in any tab signs out every tab through the `storage` event.

- *Trade-off:* like any web storage, `localStorage` can be read by script running on the origin. The mitigations are no `dangerouslySetInnerHTML` of user content, React escaping, short access-token lifetime, and server-side revocation through `auth:signOut`.
- *Earlier state:* `sessionStorage` forced a new sign-in in every tab, which broke the Shield → dashboard flows (found by S03/S08).

**API.** FastAPI verifies the Convex JWT against the deployment's JWKS and derives `userId` from `sub`. Every Convex call it makes is scoped with that ID inside Convex functions (`…ForUser`). A resource owned by someone else returns `NOT_FOUND`.

**Extension pairing (replaces pasting raw tokens).**
1. Shield creates a PKCE verifier (kept in `chrome.storage.session`) and opens `<dashboard>/extension?pair=<S256 challenge>`.
2. The signed-in user approves. Core issues an 8-character code that is stored only as a SHA-256 hash, bound to the challenge, valid for 5 minutes, single use, with at most 5 failed attempts.
3. The page posts the code to its own origin. Shield's content script accepts it only if the origin equals the configured dashboard and the challenge matches. The background worker then calls `POST /v1/extension/pair` with the verifier.
4. The code is also shown for manual entry in the popup.
5. A stolen code is useless without the verifier. A stolen challenge is useless without a signed-in user's approval.

**Extension tokens.** `fxe1.*`, HMAC-signed with `EXTENSION_TOKEN_SECRET` (Core only), 15 min, scoped, bound to a `deviceSessions` row. They are refreshed by the extension and never written to `chrome.storage.local`, which S03 asserts. They are never sent to a different backend URL: changing the URL drops the token (S10).

**Service-to-service.** Core and Convex sign requests with HMAC-SHA256 over `timestamp.nonce.body`. The receiver enforces a 5-minute window and stores used nonces. Convex accepts only operations in an explicit allow-list (`convex/http.ts` `OPS` / `EVENT_OPS`).

## Findings and recommendations

| # | Severity | Finding | Status |
|---|---|---|---|
| A1 | High (fixed) | The frontend used a mock session with no server verification | replaced with Convex Auth |
| A2 | High (fixed) | Extension auth was a raw token pasted from the dashboard | replaced with PKCE pairing |
| A3 | Medium (fixed) | Per-tab session storage broke the Shield → dashboard flows | moved to `localStorage` with cross-tab sync |
| A4 | Low | The Shield token is memory-only (`chrome.storage.session`), so the user re-pairs after a browser restart | by design (no long-lived credential at rest); documented |
| A5 | Low | No password reset or MFA flow | out of scope for the hackathon; recommended before production |
| A6 | Medium | Email addresses are not verified (anyone can register an address they do not own) | needs an email provider (Resend + domain) and Convex Auth's email + password method |
| A7 | Low | The raw `auth:signUpWithUsernamePassword` mutation stays public (the wrapper calls it), so a client could create an account without an email | such accounts are prompted in Settings to add one |
