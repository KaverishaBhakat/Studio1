# FRAUDX backend architecture

## Components

```
 Next.js dashboard ──(Convex Auth token)──┐            ┌── Convex Auth (username+password, ES256 JWT, JWKS)
                                          ▼            │
 WXT/MV3 extension ──(fxe1 extension token)──► FastAPI (Render) ──signed /internal/call──► Convex (DB + vector + crons)
                                                  ▲                                              │
                                                  └──────────── signed /internal/jobs ◄───────────┘
                                                  (job dispatch, Convex scheduler)        signed /internal/events (callbacks)
```

- **Convex** is the only datastore: users, scans, findings, events, scam patterns (+768-d vector index), official-domain references, threat indicators and feed versions, campaign graph (entities/edges/campaigns), incidents, extension sessions, reputation cache, replay nonces, rate limits. Crons recover stale jobs, enforce retention, expire indicators, clean caches/nonces/sessions.
- **FastAPI** holds all third-party keys (Gemini, Safe Browsing / VirusTotal), redacts input, runs the investigation graph, answers latency-sensitive URL checks, and renders PDFs. It is stateless apart from in-process caches (nonce cache, rate limiter, job queue) — run one instance (see DEPLOYMENT.md).
- **Dashboard** reads its own data directly from Convex public queries (`scans:list`, `scans:get`, `scans:events`, …; all owner-scoped) and calls FastAPI for anything that needs redaction, AI or providers.
- **Extension** never sees API keys. It holds a short-lived, scoped, revocable extension token and calls `/v1/url/check` and `/v1/threat-feed`.

## Trust boundaries and service authentication

| Hop | Authentication |
|---|---|
| Browser → FastAPI | `Authorization: Bearer <Convex Auth JWT>` verified locally (ES256, `aud=convex-auth`, issuer, JWKS), then resolved through `users:me` so revoked sessions fail. Or an `fxe1.` extension token (HMAC, expiry, live session check, scope intersection). |
| FastAPI → Convex | HMAC-SHA256 over `timestamp.nonce.body`, ≤300 s old, nonce single-use (stored in `replayNonces`). Only allow-listed ops on `/internal/call`; callbacks on `/internal/events`. |
| Convex → FastAPI | Same HMAC scheme on `/internal/jobs`; nonces cached in-process. |
| FastAPI → Gemini / providers | API keys from environment only. |

The user id used for every write comes from the verified token, never from request bodies.

## Investigation lifecycle

1. `POST /v1/scans` (JSON or multipart). The Privacy Gateway redacts secrets **before** anything is stored. Images are size/type/pixel-checked and re-encoded (metadata stripped); QR codes decoded locally; the image is uploaded to Convex storage only with `consent.externalImage`.
2. `scans.createForUser` stores the redacted input (`queued`) and schedules `jobs.dispatch`, which POSTs a signed job to FastAPI.
3. `JobRunner` accepts (dedupes by `scanId:attempt`, bounded backlog → 503) and runs the graph under a concurrency semaphore with a 20 s heartbeat.
4. Each stage emits ordered, idempotent events (`eventKey = attempt:key`). Late or stale writes (terminal scan, older attempt) are rejected by Convex.
5. `scans.complete` replaces findings and verifies that every evidence id cited in the report exists (`INVALID_EVIDENCE_REFERENCE` otherwise).
6. Recovery: a cron finds scans whose heartbeat is older than 120 s, re-dispatches once (attempt 2), then marks failed.

Event types: `SCAN_CREATED, PRIVACY_REDACTION_COMPLETED, EXTRACTION_COMPLETED, AGENT_STARTED, AGENT_COMPLETED, AGENT_UNAVAILABLE, REPUTATION_CHECK_COMPLETED, PATTERNS_RETRIEVED, RISK_CALCULATED, SCAN_COMPLETED, SCAN_PARTIAL, SCAN_FAILED, SCAN_RETRIED, DISPATCH_FAILED`.

## LangGraph workflow

```
validate_input → privacy_gateway → extraction → router ─┬─ social_engineering ─┐
                                                        ├─ financial           │
                                                        ├─ domain_identity     ├→ aggregate → risk → synthesis ⇄ critic → finalize → persist
                                                        ├─ reputation          │                  (≤2 repair rounds)
                                                        ├─ privacy             │
                                                        └─ retrieval ──────────┘
```

- **Router** chooses agents by input type and extracted facts (e.g. no URLs → no reputation agent).
- Agents run in parallel; each has a timeout and returns `success | unknown | error` with per-group coverage. A crashed agent becomes `AGENT_UNAVAILABLE`; the scan continues and is marked `partial`.
- **Deterministic first.** Social-engineering and financial agents always run multilingual lexicons (en/hi/bn, romanized Hindi); Gemini adds tactics only when configured and consented, and every AI finding must quote an excerpt that exists in the redacted input or it is dropped.
- **Domain/identity** checks claimed organisations against the official-domain reference (free-mail claims, sender/link mismatches, homoglyphs, lookalikes).
- **Reputation** consults reviewed indicators in Convex first, then the configured provider (Safe Browsing or VirusTotal), through a ≤30-minute cache. It never visits the URL. Private/credentialed URLs are ineligible.
- **Retrieval** uses Convex Vector Search over verified patterns (needs Gemini embeddings) plus exact domain/keyword matching. Similarity is shown as similarity, never as a fraud probability.
- **Synthesis** produces the summary (Gemini if available, otherwise localized templates). **Critic** deterministically rejects ungrounded excerpts, fabricated citations, uncited claims, unsupported URLs/phones, "this is safe" claims, overconfidence, unsafe advice and leaked sensitive values; synthesis gets the feedback and retries at most twice, then falls back to the template.
- **Persist** records the campaign graph (see below) and sends `scans.complete`.

## Risk policy 1.0

- Group weights: url_reputation 35, identity 20, social_engineering 20, financial 15, scam_patterns 10.
- Within a group, findings sharing an `independenceGroup` count once (strongest); independent findings combine as `1 − Π(1 − severity)`.
- Score = 100 · Σ contributions / Σ weights of applicable groups that produced any coverage. Coverage = weighted mean of per-group coverage.
- Bands: LOW < 30 ≤ MODERATE < 60 ≤ HIGH < 80 ≤ CRITICAL. If coverage < `MIN_EVIDENCE_COVERAGE` (0.5) and the band would be LOW/MODERATE → INCONCLUSIVE (no score shown).
- A verified-malicious finding floors the score at 80.
- The score is an evidence-weighted index under a fixed policy, not a probability.

**Enforcement is separate from risk:** BLOCK only for a reviewed `VERIFIED_MALICIOUS` indicator or a fresh provider listing; WARN for pending/suspicious indicators, provider SUSPICIOUS, or HIGH/CRITICAL risk; otherwise NONE. AI findings alone never produce BLOCK, and AI can only *propose* indicators (always `pending`).

## Threat feed and review

`threats.propose` creates pending indicators. A reviewer (`users.role = reviewer|admin`) approves, rejects or revokes. Approval bumps the feed version; `/v1/threat-feed?since=v` returns adds/revokes since that version with ready-made DNR `requestDomains` conditions. Indicators expire (cron revokes them). Only `approved` indicators ship.

## Campaign intelligence

Each completed scan becomes a private report entity linked to the public domains it mentions (excluding official domains) and the patterns it matched. Candidate report↔report links are created from shared signals (`shared_domain`, `shared_scam_pattern`, `shared_payment_demand`); a link is *strong* only with ≥2 independent signals and stays `inferred` until a reviewer approves it. Campaigns are rebuilt by union-find over reviewed strong links. The graph API (React Flow format, ≤2 hops, ≤50 nodes) shows another user's report only as "Redacted report" with no scan id or evidence. Semantic similarity alone never links people or accuses anyone.

## Privacy

Redaction (Presidio + custom recognizers, script-aware) covers OTPs (incl. Devanagari/Bengali digits and Hindi/Bengali context), passwords, CVVs, cards (Luhn), Aadhaar (Verhoeff), PAN, bank accounts, UPI ids, emails, phone numbers, cloud/API keys, JWTs, private keys and URL secret parameters. Logs are JSON and scrubbed. Scans expire after `SCAN_RETENTION_DAYS`; stored images after `RAW_UPLOAD_RETENTION_HOURS`. Deleting a scan cascades to findings, events, image and its campaign report entity.
