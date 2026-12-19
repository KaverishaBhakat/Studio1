# NOXIS: Performance Report

Measured on 2026-12-19 on the development laptop (macOS) against the local stack: local Convex, Core on `127.0.0.1:8000`, real Gemini, Safe Browsing and VirusTotal. The script is in the session scratchpad and is reproduced in the method section below. Figures are small-sample (n shown) and indicative, not a load test.

## API latency

| Operation | n | p50 | max | Target |
|---|---|---|---|---|
| `GET /health` | 20 | 0.5 ms | 13 ms | n/a |
| `GET /ready` (includes Convex probe) | 10 | 15.9 ms | 31 ms | n/a |
| `POST /v1/url/check` cold (Safe Browsing) | 5 | 173 ms | 334 ms | ≤ 2 s budget |
| `POST /v1/url/check` cached | 10 | 11.5 ms | 17.7 ms | n/a |
| `POST /v1/patterns/search` (Gemini embedding + vector search) | 5 | 496 ms | 1168 ms | n/a |
| `POST /v1/privacy/analyze` (Veil) | 10 | 4.2 ms | 12.6 ms | n/a |
| `POST /v1/scans` accept (202) | 6 | ~21 ms | 30 ms | n/a |
| Scan to terminal, deterministic only (no AI consent) | 3 | 0.31 s | 0.56 s | n/a |
| Scan to terminal, with Gemini | 3 | 4.5 s | 4.7 s | < 30 s per agent timeout |

Also observed in journeys: Safe Browsing fixture verdict in 421 ms, and the same check repeated from cache 136 ms → 22 ms. Browser journeys run in about 20 s for 11 web tests and about 12 s for 10 extension tests (local stack).

**Cloud Convex.** The same suites against `content-schnauzer-933` run much slower end to end, because every Core → Convex call crosses the internet and Convex dispatch to the laptop fails first. Exact cloud numbers are in the E2E report.

## Extension

| Item | Value |
|---|---|
| Service worker `background.js` | 20 KB |
| Popup / settings / warning page chunks | 12 / 12 / 8 KB, plus a shared 228 KB React chunk |
| Navigation blocking | DNR: evaluated by Chrome before the request, no extension round-trip |
| Link-click check | ≤ 2 s timeout (`VITE_URL_CHECK_TIMEOUT_MS`), then normal navigation within 3 s at most |
| Backend calls per navigation | none (feed sync every 30 min, health every 2 min) |

## Web

Production build (`next build`): 17 static pages plus dynamic routes, `.next/static` 1.4 MB across 27 JS chunks. No charting or graph libraries were added; the Nexus graph is hand-rolled SVG.

## Bottlenecks and recommendations

1. **Gemini** dominates investigation time (about 4 s), and the free tier hits 429 under repeated runs. Use a paid key for demos with many scans.
2. **Pattern search** p50 is about 0.5 s, mostly the embedding call. Caching query embeddings would help repeated demos.
3. **Cloud Convex from a laptop** adds a network hop to every persistence call. Host Core in the same region as Convex for production.

## Method

`perf.py` signs up a synthetic user through Convex Auth, then times each endpoint with `httpx` from the same machine. Scans are polled every 250 ms until terminal. Unique `.test` domains are used for cold URL checks, so no real site is contacted.
