# NOXIS: External Provider Test Results

All tests call the real providers with the configured keys (`backend/ai/tests/test_live_providers.py`, marker `live_provider`; run with `LIVE_PROVIDERS=1 scripts/test-all.sh`). Keys are loaded without being printed. The only "malicious" URL used is Google's official Safe Browsing test fixture, and it is never fetched.

| Provider | Test | Result |
|---|---|---|
| Gemini `gemini-3.5-flash-lite` | structured JSON output against a schema | PASS |
| Gemini `gemini-embedding-001` | embedding dimensions = 768 | PASS |
| Gemini | invalid key → `GeminiUnavailable` (no fabricated output) | PASS |
| Google Safe Browsing v4 | `http://malware.testing.google.test/testing/malware/` → `VERIFIED_MALICIOUS` | PASS |
| Google Safe Browsing v4 | `https://www.google.com/` → `NO_THREAT_DETECTED` | PASS |
| Google Safe Browsing v4 | invalid key → HTTP error, mapped to `unavailable` / `invalid_credentials` | PASS |
| VirusTotal v3 | existing URL report lookup (no submission) | PASS |
| VirusTotal v3 | invalid key → 401, mapped to `unavailable` | PASS |

Run on 2026-12-19: **6 passed** (the 2 invalid-key checks are folded into neighbouring tests).

## End-to-end provider behaviour (seen in live journeys)

| Observation | Evidence |
|---|---|
| Safe Browsing fixture blocked through the full path (Core → Shield DNR verdict) | S05 `malicious`, J07 `VERIFIED_MALICIOUS / BLOCK` in 421 ms |
| Cached check | 136 ms → 22 ms (journey suite); p50 11.5 ms cached vs 173 ms cold (performance run) |
| Gemini used by 3 agents with consent ticked | J02b annotation |
| Gemini 429 (free-tier quota) during heavy test runs | the agent is marked unavailable and the report lists it under limitations. J02 still scored MODERATE (42.4) rather than LOW. |

## Changes made

| Change | Why |
|---|---|
| `GEMINI_MODEL` changed from `gemini-2.5-flash` to `gemini-3.5-flash-lite` | 2.5 models return 404 "no longer available to new users" for this key. `gemini-3.5-flash` timed out at 25 s in testing. |
| One bounded Gemini retry (0.8 s) on `ServerError`, 429 or 5xx only; none on 4xx or timeout | a transient 500 had dropped an agent in J02 |
| VirusTotal added as a secondary provider for full investigations only | second opinion. Not used for per-navigation checks (Shield uses Safe Browsing plus the reviewed feed). |
| Local VirusTotal quota limiter (sliding 4/min and 500/day) | public API limits. Exhaustion gives `rate_limited`, never safe. |
| Concurrent identical lookups share one request | prevents spending quota twice |
| Unit tests no longer read real keys from `.env` | `conftest.py` blanks provider keys. Before this, unit tests were silently calling live APIs. |

## Limitations

- **Gemini quota.** The free tier hits 429 under repeated test runs. For a live demo, avoid running the test suite just beforehand, or use a key with more quota.
- **VirusTotal licence.** The public API is limited to non-commercial use. Keep it disabled (`REPUTATION_SECONDARY_PROVIDER=`) for any commercial deployment.
- **Safe Browsing Lookup API.** Its terms restrict commercial use as well. Production use should move to the Web Risk API.
