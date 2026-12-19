# NOXIS Shield: Extension Integration

Chrome MV3 extension (`extension/`). It is built with `npm run build` (tsc + Vite) into `extension/dist` and loaded unpacked from `chrome://extensions`. `scripts/start-dev.sh` builds it with the right API and dashboard URLs.

## What is verified in a real browser

`e2e/tests/extension.spec.ts` loads the built extension into Playwright's Chromium (persistent context, `--load-extension`). It drives the popup, the dashboard and real navigations: **10/10 PASS** (see [NOXIS_E2E_TEST_REPORT.md](NOXIS_E2E_TEST_REPORT.md)).

| # | Behaviour |
|---|---|
| S01 | MV3 service worker starts, popup renders, backend reachable, no secrets in the bundle |
| S02 | Unpaired: URL checks never return "no threat" |
| S03 | Pairing: popup **Connect Account** → dashboard tab → user approves → code delivered through the content-script bridge → PKCE exchange → popup shows "Connected". Token is in `chrome.storage.session` only. |
| S04 | A page posting a forged pairing message is ignored |
| S05b | Scanner deep scan: Google's Safe Browsing test page → DANGEROUS ("Do not visit"); example.com → valid certificate, LIKELY SAFE / CAUTION; internal targets never fetched |
| S05c | Scanner message mode returns the investigation band inline |
| S05 | Safe Browsing fixture → `malicious`; google.com → `no_threat_detected`; private IP → `unknown` |
| S06 | Manual block creates a DNR `redirect` rule. Navigation to the domain or any subdomain lands on `warning.html` before any request; unblock restores navigation. |
| S07 | Automatic mode enforces only reviewed `VERIFIED_MALICIOUS` feed indicators (`careers-tcs-offer.test`). The pending indicator is never shipped. Smart mode does not auto-block. |
| S08 | **Full Investigation** creates a scan and opens `/investigation/{id}` on the dashboard, already signed in; the scan completes |
| S09 | Disconnect revokes the device session server-side; the old token gets 401 |
| S10 | Backend outage: personal blocks still work (DNR is local), checks return unknown, recovery after the backend returns. Changing the backend URL drops the token. |

## Architecture

- **Service worker** (`background/serviceWorker.ts`). State lives in `chrome.storage.local`, and every mutation goes through a lock (`withState`). Network calls run outside the lock, so a slow backend can't deadlock the UI. Alarms: feed sync (30 min), token refresh (5 min), health (2 min).
- **Blocking is Chrome DNR only.** No page overlays are used to simulate blocking. Rule ID ranges:

  | Range | Rules | Applies in |
  |---|---|---|
  | 1+ | personal blocklist | all modes |
  | 10000+ | reviewed feed indicators, domain scope, not expired | Automatic mode |
  | 20000+ | allowlist, priority 10 | all modes |
  | 30000+ | temporary "proceed anyway" allow, priority 20, removed by alarm after 10 min | all modes |

  Every block redirects `main_frame` requests to `warning.html?domain=…&source=…`.
- **No synchronous backend check per navigation.** MV3 can't do that, and NOXIS doesn't claim to. Navigation is enforced by pre-synced DNR rules. Link clicks (Smart/Automatic) are checked by the content script, with a 3 s fallback to normal navigation. The backend is never called on every navigation, and VirusTotal is never called from the extension.
- **Warning page.** It is web-accessible, so it derives the reason from extension state, never from URL text a page could forge. "Proceed anyway" asks for confirmation and adds a 10-minute session allow rule.
- **Messages.** Content scripts may only send `CHECK_LINK`, `GET_LINK_POLICY` and `PAIRING_CODE_RECEIVED`. Everything else must come from an extension page.
- **History** stores URLs with query strings stripped.
- **Manifest.** MV3, `minimum_chrome_version` 116, CSP `script-src 'self'; object-src 'self'`. Web-accessible resources are limited to `warning.html` and `assets/*`.

## Site scanner (`scanner.html`)

Opened from the popup's **Deep Scan Website** card (current tab, runs automatically) or from History, Settings and the warning page.

- **Website.** `DEEP_SCAN_URL` → `POST /v1/url/deep-scan`. NOXIS Core fetches the page; the browser never loads it. The dashboard shows a safety gauge, risk per category (hatched = check unavailable, never counted as safe), warning signals with quoted evidence, the Gemini assessment, connection and certificate, domain age and registrar, threat intelligence, page content and link mix, the data the page asks for (password, OTP, card, Aadhaar/PAN fields and where forms submit) and scam-pattern wording. Actions: block the domain (DNR) or open a full investigation.
- **Message / text.** Creates a full investigation (`POST /v1/scans`, optional Gemini consent, text redacted first) and polls `GET /v1/scans/{id}/report` via `GET_SCAN_REPORT`, showing the band, findings and actions inline.
- Without a working Gemini key the result uses the deterministic checks and says so in the AI panel and in Limitations.

## Verdict vocabulary

`malicious`, `suspicious`, `no_threat_detected`, `blocked`, `unknown`. There is no "safe": "No threat detected" means only that no provider or reviewed indicator flagged the URL. An unavailable provider gives `unknown`. Old stored "safe" verdicts and the old hard-coded demo feed are migrated away on load.

## Known limitations

| Limitation | Impact |
|---|---|
| Token is memory-only, so re-pair after a browser restart | one extra step. No long-lived credential is stored at rest. |
| `dashboardUrl` is fixed at build time (editable in Settings) | rebuild or edit when NOXIS Web moves |
| Link-click checks run only on left-clicks without modifiers on cross-origin links | middle-click and "open in new tab" go straight to DNR enforcement |
| Feed enforcement needs Automatic mode | Smart mode warns on link clicks only |
