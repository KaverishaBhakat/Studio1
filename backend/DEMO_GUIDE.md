# FRAUDX demo guide

Everything here uses **synthetic fixtures**: messages written for the demo and reserved `.test` domains that do not resolve. Never navigate to live malicious websites during a demo, and do not paste real victims' messages.

Fixtures loaded by `scripts/seed.py` (all `synthetic: true`):

| Fixture | Purpose |
|---|---|
| `careers-tcs-offer.test` indicator, **approved**, `VERIFIED_MALICIOUS` | shows BLOCK from a reviewed indicator |
| `parcel-indiapost.test` indicator, **pending**, `SUSPICIOUS` | shows that pending indicators warn but never ship in the feed |
| 49 scam patterns (12 categories, en/hi/bn) | retrieval and "related patterns" |
| Linked pair `job-fee-offer-letter-en` ↔ `job-fee-hr-whatsapp-en` | campaign graph |
| 22 official-domain references | identity checks (hand-compiled; verify before production) |

Real organisation names appear only as impersonation targets or in legitimate-style controls.

## Setup

Follow DEPLOYMENT.md §1. Use a paid/warm backend for live demos (cold starts look like hangs). Tell the audience whether Gemini and a reputation provider are configured — `/ready` shows it, and reports say `partial` when AI is unavailable.

Get a user token (local stack):

```bash
TOKEN=$(curl -s localhost:3210/api/mutation -H 'content-type: application/json' \
  -d '{"path":"auth:signUpWithUsernamePassword","args":{"username":"demo_user","password":"demo-password-123"},"format":"json"}' \
  | python3 -c 'import sys,json;print(json.load(sys.stdin)["value"]["tokens"]["accessToken"])')
# tokens last ~60 s; re-run with signInWithUsernamePassword when you get 401
```

## Script (about 6 minutes)

**1. Privacy first (30 s).**
```bash
curl -s localhost:8000/v1/privacy/analyze -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"text":"Your OTP is 834221. Pay to hr.desk@ybl, card 4111 1111 1111 1111"}'
```
Point out: types and positions only; the OTP and card number are never echoed or stored.

**2. Investigate a job-fee scam (90 s).**
```bash
curl -s localhost:8000/v1/scans -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"inputType":"recruitment","consent":{"externalAi":true},
 "text":"Congratulations! You are shortlisted for a remote analyst job at TCS. Pay the refundable registration fee of Rs 2,999 within 24 hours to receive your offer letter. Apply at https://careers-tcs-offer.test/apply"}'
```
Poll `/v1/scans/<id>/events` to show agents running in parallel, then `/report`: risk band with coverage, findings each quoting the message, identity mismatch (TCS claim vs `.test` domain), related synthetic patterns with their source, **BLOCK** because of the reviewed synthetic indicator, recommended actions, and the `limitations` list.

**3. Legitimate control (30 s).** Same flow with: *"Your interview with the TCS recruitment team is tomorrow at 11 AM. Details are at https://www.tcs.com/careers. TCS never charges a fee."* → LOW, identity CONSISTENT, no campaign links. Emphasise that FRAUDX shows "no threat detected", never "safe".

**4. Multilingual (30 s).** Hindi digital-arrest message: *"मैं सीबीआई अधिकारी हूं, आप डिजिटल अरेस्ट में हैं। किसी को न बताएं और पैसे भेजें।"* → guidance in Hindi.

**5. Browser protection (60 s).**
```bash
EXT=$(curl -s localhost:8000/v1/extension/session -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"scopes":["url:check","feed:read"]}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
curl -s localhost:8000/v1/url/check -H "authorization: Bearer $EXT" -H 'content-type: application/json' -d '{"url":"https://portal.careers-tcs-offer.test/login","requestId":"demo-0001"}'
curl -s localhost:8000/v1/url/check -H "authorization: Bearer $EXT" -H 'content-type: application/json' -d '{"url":"http://169.254.169.254/latest","requestId":"demo-0002"}'
curl -s "localhost:8000/v1/threat-feed?since=0" -H "authorization: Bearer $EXT"
```
Show: BLOCK with evidence marked `synthetic`; the metadata address is *ineligible* (no lookup, no fetch); the feed contains the approved indicator with a DNR condition but not the pending one. State the limit: the extension cannot stop every malicious page from loading.

**6. Campaign + human review (60 s).** Submit a second, differently worded fee scam on the same `.test` domain from another user → `candidateLinks ≥ 1`. Approve the strong link as a reviewer (`POST /v1/review/edges/<edgeId>`; get the id from `npx convex run campaigns:forScan '{"scanId":"<id>"}'`). Show `/v1/campaigns/<id>/graph`: the other user's report appears only as "Redacted report". Similarity alone never links or accuses anyone.

**7. Incident response (45 s).**
```bash
curl -s localhost:8000/v1/incidents -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"scenarios":["payment_made"],"language":"en","timeline":[{"at":1797000000000,"description":"Paid Rs 2,999 via UPI"}]}'
curl -s localhost:8000/v1/incidents/export -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"incidentId":"<id>"}' -o incident.pdf
```
Show bank-first ordering, 1930 / cybercrime.gov.in, defanged URLs in the PDF. FRAUDX does not file complaints or contact anyone, and cannot guarantee recovery.

**8. Delete (15 s).** `DELETE /v1/scans/<id>` → findings, events, image and campaign entry are removed.

## Talking points to keep honest

- Benchmark numbers come only from `BENCHMARK_RESULTS.md`; configurations that were not measured are marked BLOCKED there.
- Without Gemini, reports are deterministic-only and marked `partial`; recall on English messages is noticeably lower in that mode.
- Without a reputation provider, URL verdicts rely on reviewed indicators and structural signals only.
