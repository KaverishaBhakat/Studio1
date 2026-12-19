# FRAUDX backend

**Detect. Protect. Prevent.** Agentic digital trust and safety backend: investigates suspicious messages, screenshots, QR codes and URLs, explains the evidence, protects users through a browser extension contract, and guides them through incident response.

This folder holds the whole backend:

| Path | What it is |
|---|---|
| `convex/` | Convex: database, vector index, Convex Auth (username + password), scheduled jobs, signed internal HTTP endpoints |
| `ai/` | FastAPI service: privacy gateway, LangGraph multi-agent investigation, risk engine, URL checks, PDF export |
| `datasets/` | Synthetic scam patterns, official-domain reference, held-out evaluation set (all labelled synthetic) |
| `render.yaml` | Render Blueprint for the FastAPI service |

Status: **not production-ready.** See [BACKEND_READINESS.md](BACKEND_READINESS.md) for exactly what is tested, what needs configuration, and what is missing.

## Documents

- [BACKEND_IMPLEMENTATION_PLAN.md](BACKEND_IMPLEMENTATION_PLAN.md): audit, decisions, phases
- [BACKEND_READINESS.md](BACKEND_READINESS.md): tested status of every feature
- [ARCHITECTURE.md](ARCHITECTURE.md): components, data flow, agents, risk policy
- [API_REFERENCE.md](API_REFERENCE.md): endpoints, auth, schemas, errors, extension contract
- [SECURITY.md](SECURITY.md): threat model, controls, provider terms, known gaps
- [BENCHMARK_RESULTS.md](BENCHMARK_RESULTS.md): measured ablation results (generated)
- [DEPLOYMENT.md](DEPLOYMENT.md): local stack, Convex and Render deployment, configuration
- [DEMO_GUIDE.md](DEMO_GUIDE.md): demo script using synthetic fixtures only

## Quick start (local, no cloud account)

Requires Node 20+, Python 3.13.

```bash
cd backend
npm install
CONVEX_AGENT_MODE=anonymous npx convex dev          # local Convex on :3210/:3211; keep running
# in another shell (first time only):
npx convex env set INTERNAL_SIGNING_SECRET "$(openssl rand -hex 32)"
npx convex env set BACKEND_URL http://127.0.0.1:8000

cd ai
python3.13 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env    # fill CONVEX_URL, CONVEX_SITE_URL, the same INTERNAL_SIGNING_SECRET, a new EXTENSION_TOKEN_SECRET
.venv/bin/python -m scripts.seed                    # synthetic patterns, references, demo indicators
.venv/bin/uvicorn app.main:app --port 8000
```

Tests:

```bash
cd backend/ai
.venv/bin/python -m pytest -m "not integration"     # unit tests, all external services mocked
.venv/bin/python -m pytest -m integration           # live tests against the local stack above
.venv/bin/python -m scripts.benchmark               # regenerates ../BENCHMARK_RESULTS.md
```

Without `GEMINI_API_KEY` the service runs deterministic-only and marks every report `partial`; without a reputation provider, URL verdicts never become "verified". Both are stated in each response.

## Ground rules this backend keeps

No Clerk, no blockchain/Web3, no extra databases: Convex is the only datastore and vector store. API keys stay server-side. Suspicious URLs are never fetched by the backend. AI output never triggers blocking on its own; only reviewed indicators or verified provider listings can. Raw OTPs, passwords, card numbers and similar are redacted before anything is stored or sent to an AI model.
