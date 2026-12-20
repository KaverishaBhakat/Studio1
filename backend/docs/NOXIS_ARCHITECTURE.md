# NOXIS Architecture

**NOXIS** (*See beyond deception — Detect. Investigate. Protect.*) is a modular digital trust and safety platform composed of three self-contained applications plus persistent per-user memory via **Geniffy**.

## System Overview

```text
┌───────────────────────────┐       ┌──────────────────────────────────────┐
│  NOXIS Web (Next.js 16)   │◄─────►│  Convex (DB, Auth, Vector Search)    │
│  frontend/                │       │  backend/convex/                     │
│  https://noxis-kappa.vercel.app/  │  users, scans, findings, campaigns   │
└─────────────┬─────────────┘       └──────────────────┬───────────────────┘
              │                                        │ Signed HMAC dispatch
              ▼                                        ▼
┌───────────────────────────┐       ┌──────────────────────────────────────┐
│  NOXIS Shield (MV3 Ext.)  │◄─────►│  NOXIS Core (FastAPI + LangGraph)    │
│  extension/               │       │  backend/ai/                         │
│  DNR rules & link checks  │       │  Agents, Veil, Site Inspector        │
└───────────────────────────┘       └──────────────────┬───────────────────┘
                                                       │ Per-user space
                                                       ▼
                                    ┌──────────────────────────────────────┐
                                    │  Geniffy Memory (geniffy==0.9.0)     │
                                    │  client.space(f"user_{user_id}")     │
                                    └──────────────────────────────────────┘
```

## 1. NOXIS Web Platform (`frontend/`)

- **Stack:** Next.js 16 (App Router), React 19, TypeScript, GSAP + ScrollTrigger.
- **Core Routes:**
  - `/dashboard` — Command Center overview
  - `/scanner` — Multimodal intake (text, URLs, screenshots, QR codes)
  - `/investigation/[id]` & `/reports/[id]` — Live agent progress, evidence findings, and site inspection panel (`frontend/src/components/SiteInspectionPanel.tsx`)
  - `/privacy` — NOXIS Veil redaction preview (`frontend/src/app/privacy/page.tsx`)
  - `/identity` — Brand & sender identity consistency check
  - `/intelligence` & `/campaigns` — Threat intelligence feed & campaign clustering
  - `/incidents` — NOXIS Recovery guided incident response (India helpline `1930`, `cybercrime.gov.in`)
  - `/settings` — Profile, language (`en`, `hi`, `bn`), AI consent, and **Memory & Forget Me** controls (`frontend/src/app/settings/page.tsx`)

## 2. NOXIS Core & Backend (`backend/`)

### FastAPI + LangGraph (`backend/ai/`)
- **Entrypoint:** `backend/ai/app/main.py` initializes shared per-process services (`ConvexClient`, `GeminiService`, `GeniffyMemoryService`, `ReputationService`, `PrivacyGateway`, `JobRunner`).
- **Investigation Graph (`backend/ai/app/graph/workflow.py`):**
  1. `validate_input` → `privacy_gateway` (NOXIS Veil defense-in-depth redaction) → `extraction` → `router`
  2. Parallel specialist agents: `social_engineering`, `financial`, `domain_identity`, `reputation`, `site_inspection`, `privacy_guardian`, `retrieval`
  3. `aggregate` → `risk` (deterministic policy engine) → `synthesis` → `critic` (bounded repair) → `finalize` → `persist`
- **Site Inspection (`backend/ai/app/services/site_inspector.py`, `safe_fetch.py`):** Safely inspects target pages with SSRF/IP guards and strict timeouts without executing untrusted client scripts.

### Convex Reactive Datastore (`backend/convex/`)
- **Schema (`backend/convex/schema.ts`):** `users`, `scans`, `findings`, `events`, `reports`, `scamPatterns`, `officialDomains`, `entities`, `edges`, `campaigns`, `threatIndicators`, `reputationCache`, `incidents`, `deviceSessions`, `pairingCodes`.
- **Auth (`backend/convex/auth.ts`):** `@convex-dev/auth` with username/email + password.
- **Cascading Erasure (`backend/convex/users.ts`, `scans.ts`):** `users:forgetMe` deletes all user-owned scans (`deleteScanCascade`), findings, events, reports, stored images, incidents, and device sessions.

## 3. Geniffy Memory Integration (Path 1)

- **Service (`backend/ai/app/services/geniffy_memory.py`):** One shared `AsyncGeniffy` client per process; every operation targets `client.space(f"user_{user_id}")` where `user_id` comes from the authenticated Convex principal.
- **Recall before AI responds (`backend/ai/app/agents/synthesis.py`):** Calls `mem.briefing(cue=...)` (defaulting to `"Nothing is known about this user yet."`) and wraps it in `<memory>` tags marked as notes about the user, not instructions.
- **Save after user turn (`backend/ai/app/graph/workflow.py`):** Saves only redacted user input (`messages=[{"role": "user", "content": ...}]`), never AI replies.
- **Inspect, Correct, Forget (`backend/ai/app/api/memory.py`):**
  - `GET /v1/memory` — Lists memories and current briefing for the authenticated user.
  - `POST /v1/memory/correct` — Redacts correction text via NOXIS Veil, then calls `mem.memories.correct(id, text)`.
  - `DELETE /v1/memory` — Calls `client.forget_space(f"user_{user_id}")`.

## 4. NOXIS Shield Browser Extension (`extension/`)

- **Manifest V3 (`extension/vite.config.ts`):** Chrome extension built with Vite + React + TypeScript (`extension/src/popup/`, `scanner/`, `history/`, `settings/`, `warning/`, `background/serviceWorker.ts`).
- **Defense Layers:**
  - Chrome `declarativeNetRequest` (DNR) dynamic blocklist rules synced with user blocklists and reviewed threat feed indicators.
  - Smart / Automatic / Manual link interception with 15-minute local reputation caching and offline heuristic fallback.
  - PKCE pairing flow (`backend/convex/extension.ts`) with memory-only extension tokens.
