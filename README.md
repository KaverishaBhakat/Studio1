<p align="center">
  <img src="https://www.buildathon.studio1hq.com/brand-kit/readme-banner.jpg" alt="Buildathon 2026 by Studio1" width="100%" />
</p>

<h1 align="center">NOXIS</h1>

<p align="center">See beyond deception — Agentic AI Digital Trust &amp; Safety Platform (Detect. Investigate. Protect.) for everyday users and security analysts.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Buildathon-2026-2f8cff?style=flat-square" alt="Buildathon 2026" />
  <img src="https://img.shields.io/badge/Problem%20statement-Digital%20Trust%20%26%20Safety-f26a1b?style=flat-square" alt="Problem statement" />
  <img src="https://img.shields.io/badge/Memory-Geniffy-17b26a?style=flat-square" alt="Built with Geniffy" />
</p>

<p align="center">
  <a href="#demo">Demo</a> ·
  <a href="#the-problem">Problem</a> ·
  <a href="#how-geniffy-is-used">Geniffy</a> ·
  <a href="#run-it-locally">Run it</a> ·
  <a href="#team">Team</a>
</p>

---

## Demo

| | |
| --- | --- |
| Video (3 minutes) | _Add 3-minute demo video link before submission_ |
| Live app | [https://noxis-kappa.vercel.app/](https://noxis-kappa.vercel.app/) (live) · `http://localhost:3000` (local) |
| Slides (PDF) | [backend/docs/NOXIS_Buildathon_2026.pdf](backend/docs/NOXIS_Buildathon_2026.pdf) |
| Architecture & Audit Docs | [backend/docs/NOXIS_ARCHITECTURE.md](backend/docs/NOXIS_ARCHITECTURE.md) · [backend/docs/NOXIS_SECURITY_AUDIT.md](backend/docs/NOXIS_SECURITY_AUDIT.md) |

## The problem

Digital deception hides inside everyday messages, recruitment offers, payment QR codes, and lookalike login portals. Existing tools either give opaque "safe/unsafe" labels with no evidence, expose sensitive user data (OTPs, API keys, account numbers) to external models, or fail to connect isolated suspicious events across sessions and browser navigation.

## What we built

**NOXIS** (*See beyond deception. Detect. Investigate. Protect.*) is a unified, monochromatic digital trust and safety platform with three self-contained modules:

- **NOXIS Web Platform (`frontend/`)**: Next.js 16 + TypeScript workspace featuring the landing page, **Command Center** (`/dashboard`), **Multimodal Scanner** (`/scanner` for text, URLs, screenshots, QR codes, emails, recruitment lures), **Live Investigation Room** (`/investigation/[id]`), **Explainable Trust Reports** (`/reports/[id]`), **NOXIS Intel** (`/intelligence`), **NOXIS Nexus** (`/campaigns`), **Digital Identity Consistency** (`/identity`), **NOXIS Veil** (`/privacy`), **NOXIS Recovery** (`/incidents` with India helpline `1930` and `https://cybercrime.gov.in/`), and **Knowledge Base** (`/knowledge`).
- **NOXIS Core & Backend (`backend/`)**: FastAPI + LangGraph multi-agent orchestration (`backend/ai/`) paired with Convex reactive database, Vector Search, and username/password authentication (`backend/convex/`, no Clerk or Web3).
- **NOXIS Shield (`extension/`)**: Chrome Manifest V3 browser extension enforcing `declarativeNetRequest` (DNR) blocklists, Smart/Automatic/Manual link interception, 15-minute reputation caching, offline heuristic fallback, and a full-page warning interstitial.

## How Geniffy is used

| Step | What happens | Code |
| --- | --- | --- |
| Initialize & Isolate | One shared `AsyncGeniffy` client per process with per-user spaces (`client.space(f"user_{user_id}")`) | [backend/ai/app/services/geniffy_memory.py](backend/ai/app/services/geniffy_memory.py) · [backend/ai/app/main.py](backend/ai/app/main.py) |
| Recall & Continue | Before Gemini synthesizes a report, recalls `mem.briefing(cue=...)` inside `<memory>` tags (as notes, not instructions) | [backend/ai/app/agents/synthesis.py](backend/ai/app/agents/synthesis.py) |
| Redact & Save | NOXIS Veil strips OTPs, passwords, API keys, and card numbers; then saves only redacted `role: "user"` messages via `mem.memories.add(...)` | [backend/ai/app/services/redaction.py](backend/ai/app/services/redaction.py) · [backend/ai/app/graph/workflow.py](backend/ai/app/graph/workflow.py) |
| Correct & Forget Me | Users can inspect/correct memories (`mem.memories.correct`, `users:correctMemory`) or erase all data (`client.forget_space`, `users:forgetMe`) | [backend/ai/app/api/memory.py](backend/ai/app/api/memory.py) · [backend/convex/users.ts](backend/convex/users.ts) · [frontend/src/app/settings/page.tsx](frontend/src/app/settings/page.tsx) |
| Test | Unit tests + live `mem.sources.wait(source.id)` → `briefing` → `forget_space` roundtrip test | [backend/ai/tests/test_geniffy_memory.py](backend/ai/tests/test_geniffy_memory.py) |

- **Spaces:** One shared `Studio1` project space in Geniffy for architecture/engineering memory (`noxis-project-context`); runtime user memory is isolated per authenticated user in `client.space(f"user_{user_id}")` (`backend/ai/app/services/geniffy_memory.py`).
- **Data:** Test and synthetic fixtures only; raw OTPs, passwords, API keys, and card/account numbers are redacted by NOXIS Veil before storage or external AI calls. No API keys are committed (all secrets live in untracked `.env` / `.env.local` files or Convex/Render environment variables).
- **Verify Geniffy integration:** Set `GENIFFY_API_KEY` in `backend/ai/.env` (see [backend/ai/.env.example](backend/ai/.env.example)) and run `cd backend/ai && .venv/bin/pytest tests/test_geniffy_memory.py -v` (runs unit tests + live `memories.add` → `sources.wait` → `briefing` → `forget_space` roundtrip).

## Impact

- **Zero secret leakage to external AI:** NOXIS Veil redacts sensitive tokens before model invocation and keeps `GEMINI_API_KEY`, `VIRUSTOTAL_API_KEY`, `GOOGLE_SAFE_BROWSING_API_KEY`, and signing secrets strictly server-side.
- **Deterministic + explainable verdicts:** Every risk score is backed by traceable evidence findings and explicit coverage/limitations rather than black-box guesses.
- **Resilient offline browser defense:** NOXIS Shield continues enforcing installed DNR rules and local heuristics even when the backend is unavailable.

## How it works

1. **Multimodal Intake & Privacy Gateway**: User submits text, URL, screenshot, or QR payload in `frontend/` or `extension/`. NOXIS Veil strips sensitive tokens.
2. **LangGraph Agentic Orchestration (`backend/ai/app/graph/workflow.py`)**: `validate_input -> privacy_gateway -> extraction -> router` fans out across parallel agents (`social_engineering`, `financial`, `domain_identity`, `reputation`, `privacy_guardian`, `retrieval`), then runs `aggregate -> risk -> synthesis -> critic -> finalize -> persist`.
3. **Reactive State & Semantic Memory (`backend/convex/`)**: Convex stores scans, findings, events, campaigns, and reviewed patterns with Gemini Embeddings + Vector Search.
4. **Proactive Browser Enforcement (`extension/`)**: NOXIS Shield syncs threat indicators and personal blocklists into Chrome DNR dynamic rules and intercepts suspicious external links before navigation.

## Project structure

```text
Studio1/
├── README.md                    # Project overview and setup
├── .env.example                 # Public environment template (no secrets)
├── .gitignore                   # Ignores node_modules, .next, dist, .venv, .env*
├── docs/                        # NOXIS architecture, audit, readiness, demo & test docs
├── frontend/                    # Next.js 16 + TypeScript + GSAP landing & 18 app routes
├── backend/
│   ├── convex/                  # Convex schema, auth, campaigns, scans, extension sessions
│   ├── ai/                      # FastAPI + LangGraph multi-agent service & deterministic risk engine
│   └── datasets/                # Synthetic scam patterns, official domains, evaluation fixtures
├── extension/                   # Chrome Manifest V3 NOXIS Shield (Vite + React + TS + src/ui)
├── e2e/                         # Playwright journeys: NOXIS Web + NOXIS Shield loaded in Chromium
└── scripts/                     # setup-dev, start-dev, health-check, test-all, build-all, secret-scan
```

## Run it locally

Requirements: Node 20+, Python 3.11+, Chrome 116+.

```bash
scripts/setup-dev.sh            # installs deps, creates .venv, copies .env templates (never overwrites), checks required vars
scripts/start-dev.sh --seed     # local Convex -> NOXIS Core :8000 -> NOXIS Web :3000 -> builds NOXIS Shield; seeds once
scripts/health-check.sh         # Convex, Core readiness, Gemini, providers, CORS, extension build
scripts/test-all.sh             # typechecks, unit, live integration + journeys, Playwright web + extension journeys
scripts/build-all.sh            # production builds + bundle secret scan
scripts/start-dev.sh stop       # stops only what start-dev started
```

- Use the cloud dev deployment instead of a local one with `NOXIS_CONVEX=cloud`.
- Run on another web port with `WEB_PORT=3001` (add `WEB_MODE=prod` when a `next dev` already runs in `frontend/`).
- Then load the extension: `chrome://extensions` → **Developer mode** → **Load unpacked** → `extension/dist/`. Open the popup → **Connect Account** → approve in the dashboard tab.

Every variable is documented in [docs/NOXIS_ENVIRONMENT_GUIDE.md](docs/NOXIS_ENVIRONMENT_GUIDE.md). Secrets live only in `backend/ai/.env` and the Convex deployment env, never in the frontend or extension. Never commit `.env` or `.env.local`.

<details><summary>Manual steps (without the scripts)</summary>

```bash
cd backend && npm install && npx convex dev            # Convex (needs INTERNAL_SIGNING_SECRET + BACKEND_URL set on the deployment)
cd backend/ai && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env && .venv/bin/python -m scripts.seed && .venv/bin/uvicorn app.main:app --port 8000
cd frontend && cp .env.example .env.local && npm install && npm run dev
cd extension && cp .env.example .env.local && npm install && npm run build
```
</details>

## Testing and readiness

| Layer | Result (2026-12-19, against cloud Convex `content-schnauzer-933`) |
|---|---|
| Core unit tests | 108 passed |
| Geniffy Memory (unit + live `api.geniffy.com` roundtrip) | 3 passed (2026-12-20, `test_geniffy_memory.py`) |
| Live integration + user journeys (real Convex, Gemini, Safe Browsing) | 39 passed |
| Browser journeys, NOXIS Web (Playwright: sign-in, live investigation, report, Veil, identity, Intel, Nexus, Recovery, outage) | 11 passed |
| Browser journeys, NOXIS Shield loaded in Chromium (pairing, DNR blocking, feed, outage) | 10 passed |

Docs: [Architecture](backend/docs/NOXIS_ARCHITECTURE.md) · [Security audit](backend/docs/NOXIS_SECURITY_AUDIT.md) · [Slides (PDF)](backend/docs/NOXIS_Buildathon_2026.pdf)

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, GSAP + ScrollTrigger, custom CSS & `DotMatrix` / `DitherCanvas` |
| Backend | Python 3.13, FastAPI, Pydantic, LangGraph, Deterministic Risk Engine |
| Database & Auth | Convex, Convex Vector Search, `@convex-dev/auth` (username + password) |
| AI & Embeddings | Google Gemini (`gemini-3.5-flash-lite`, `gemini-embedding-001`) |
| Browser Defense | Chrome Manifest V3, `declarativeNetRequest`, Vite, React, TypeScript |
| Threat Reputation | Google Safe Browsing (primary), VirusTotal report lookup (second opinion for full investigations, quota-guarded), reviewed indicator feed |
| Memory | Geniffy Python SDK (`geniffy==0.9.0`, per-user `user_<id>` spaces via `GENIFFY_API_KEY`) |

## Known limitations

- **Providers:** Without `GEMINI_API_KEY`, investigations are deterministic-only and say so. The free Gemini tier returns 429 under heavy use: the affected agent is reported unavailable, never faked. An unavailable reputation provider gives `unknown`, never safe.
- **Browser enforcement:** blocking uses Chrome DNR rules for your blocklist and reviewer-approved feed indicators (Automatic mode). MV3 cannot synchronously ask the backend before every navigation, and NOXIS does not claim to. Link clicks are checked within 2 s.
- **Shield session:** the extension token is memory-only, so re-pair after a browser restart.
- **Cloud Convex with a laptop API:** Convex cannot reach `localhost`, so NOXIS Core starts jobs itself. A scan interrupted by a Core crash fails rather than retrying until Core has a public URL.
- **Risk scores** are an evidence-weighted index under a fixed policy, not fraud probabilities. Similarity is not proof of common ownership.

## Team

| Name | Role | GitHub |
| --- | --- | --- |
| Saikat Bera | Creator & Full-Stack / AI Architect | [@Saikat-Bera04](https://github.com/Saikat-Bera04) |
| Kaverisha Bhakat | Frontend | [@KaverishaBhakat](https://github.com/KaverishaBhakat) |

## Submission checklist

- [x] Self-contained `frontend/`, `backend/`, and `extension/` modules with `.env.example` templates and no committed API keys
- [x] `README.md` documents where and how Geniffy is used with verified repository file links
- [x] "Forget me" (`client.forget_space`, `users:forgetMe`) and correct-memory (`mem.memories.correct`, `users:correctMemory`) controls in [backend/ai/app/api/memory.py](backend/ai/app/api/memory.py), [backend/convex/users.ts](backend/convex/users.ts), and [frontend/src/app/settings/page.tsx](frontend/src/app/settings/page.tsx)
- [x] `frontend/` TypeScript check (`tsc --noEmit`) and production build (`next build`) passing
- [x] `extension/` TypeScript check and Vite MV3 build (`extension/dist/`) passing
- [x] Presentation slides added at [backend/docs/NOXIS_Buildathon_2026.pdf](backend/docs/NOXIS_Buildathon_2026.pdf)
- [ ] Add 3-minute demo video link
- [ ] Submit the Buildathon developer feedback form

---

<p align="center">Built at <a href="https://www.buildathon.studio1hq.com">Buildathon 2026</a> by Studio1 · Memory by <a href="https://geniffy.com">Geniffy</a></p>
