# NOXIS: Hackathon Demo Guide

Every step below is covered by an automated journey that passed (test IDs in brackets). Use only the synthetic fixtures listed here: never visit a live malicious site, never enter real credentials, never make a payment.

## Before the demo (10 minutes)

1. Start the stack:
   ```bash
   NOXIS_CONVEX=cloud scripts/start-dev.sh
   ```
   If `:3000` is already used by your own `next dev` pointed at the cloud, either use that server, or add `WEB_PORT=3001 WEB_MODE=prod`.
2. Run `scripts/health-check.sh`. Every line should be ✓ and the overall status `ready`.
3. Load `extension/dist` in `chrome://extensions` (Developer mode → Load unpacked). It must be built for the same web port: `start-dev.sh` does this.
4. Create a demo account on `/login` → **Create one** (full name, username, email, password). You can then sign in with either the username or the email.
5. Pair Shield: popup → **Connect Account** → **Approve connection** on the tab that opens. The popup then shows "Connected" [S03]. Re-pair after any browser restart.
6. **Don't run the test suite in the hour before the demo.** It uses up the free Gemini quota (429s show as "agent unavailable").

## Fixtures

| Use | Value |
|---|---|
| Suspicious recruitment text | *Congratulations! You are selected for a Work From Home data entry job… pay a refundable registration fee of Rs 2,499 within 2 hours to UPI id hrdesk.jobs@okaxis. Do not share this offer with anyone. Complete the form at http://careers-tcs-offer.test/apply* |
| Benign control | *Hi team, reminder that the quarterly planning meeting moved to Thursday 3pm in room 4B.* |
| Reviewed synthetic indicator (feed) | `careers-tcs-offer.test` (labelled SYNTHETIC) |
| Google's official Safe Browsing test URL | `http://malware.testing.google.test/testing/malware/` (check it, never open it) |
| Domain to block manually | `noxis-blocked-demo.test` |
| Veil input | `Your OTP is 482913. Password: Hunter2-Example!` |
| Identity mismatch | organisation `State Bank of India`, sender `alerts@sbi-kyc-update.test` |
| Hindi pattern search | `नौकरी के लिए पंजीकरण शुल्क जमा करें` |

## Script (about 7 minutes)

1. **New Investigation** (`/scanner`). Paste the suspicious text and tick **Allow Gemini analysis**. Say that sensitive data is redacted before storage or AI. Click **Launch Investigation**.
2. **Live investigation.** The header reads "Live via Convex subscription". Agents start and complete in real time; point at the "· Gemini" markers [J02, J02b].
3. **Trust report.** Show the score and band, the per-group contributions, findings linked to evidence, related reviewed patterns, and the disclaimer that the score is not a probability. Typical result: HIGH or CRITICAL, because the reviewed indicator `careers-tcs-offer.test` matches [J02].
4. **Control.** Investigate the benign text: it comes out LOW [J03].
5. **NOXIS Veil** (`/privacy`). OTP and password are redacted; nothing is stored [J05].
6. **Identity** (`/identity`). Claimed SBI versus a look-alike sender domain [J06].
7. **NOXIS Intel** (`/intelligence`). Run the Hindi search to show multilingual similarity. Check the Safe Browsing test URL: `VERIFIED_MALICIOUS / BLOCK`. Check `http://localhost:8000/admin`: ineligible, never fetched [J07].
8. **NOXIS Nexus** (`/campaigns`). Open the campaign graph, then use zoom and the basis filter [J08].
9. **NOXIS Shield.**
   - Popup → Settings → block `noxis-blocked-demo.test`. Visit `http://noxis-blocked-demo.test/`: Chrome stops it before loading and shows the warning page with "Your blocklist (browser DNR rule)" [S06].
   - Switch to **Automatic**, then **Sync now**. Visit `http://careers-tcs-offer.test/apply`: it is blocked by the reviewed feed [S07].
   - Click **Full Investigation** on a page: the dashboard opens the investigation already signed in [S08].
10. **NOXIS Recovery** (`/incidents`). Select "Shared an OTP" and **Generate Recovery Plan**. Tick a step and reload: it persists. Export the PDF. Point out the official resources (1930, cybercrime.gov.in) and that recovery is never guaranteed [J09].
11. **Resilience (optional).** Stop Core. The web header shows "API: offline" and Shield's blocks still work, but nothing is ever shown as safe [J10, S10].

## If something goes wrong

| Symptom | Fix |
|---|---|
| Login fails with "Too many attempts" | Convex Auth limits sign-ins per account. Wait a few minutes or use another account. |
| An agent shows "unavailable" | Gemini quota (429). The deterministic result still stands; say so honestly. |
| Shield shows "Disconnected" | the browser restarted or the backend URL changed: pair again |
| Warning page doesn't appear | check the Shield mode (feed blocks need Automatic) and that the rule exists (Settings → DNR counts) |
| `/ready` says `convexFunctions: missing` | `cd backend && npx convex dev --once` |
