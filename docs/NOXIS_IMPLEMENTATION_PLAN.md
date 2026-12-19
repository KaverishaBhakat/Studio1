# NOXIS — Implementation Plan

## Phase 1: Rebranding & Shared Design System
- Rebrand `packages/ui/` (export `NoxisLogo` alongside `Logo` alias, add `RiskIndicator`, `EvidenceCard`, `EmptyState`, `LoadingState`, `ErrorState`).
- Update `frontend/` metadata, package name (`noxis-frontend`), and `.env.example` (`NEXT_PUBLIC_APP_NAME=NOXIS`, `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000`, `NEXT_PUBLIC_APP_URL=http://localhost:3000`).
- Update `extension/` to **NOXIS Shield** with backward-compatible storage migration from `fraudx_state_v1`.

## Phase 2: Complete NOXIS Landing Page (`frontend/src/app/page.tsx`)
- Preserve exact `Hero` (video + chamfered cutout + `DotMatrix` + `SplitActionButton`), `About` (`ScrollFlower`), and `FeatureCards` (`01`, `S/01`, `A/01` with `DitherCanvas`).
- Add all NOXIS sections in matching monochromatic brutalism + `#f04100` accent:
  - `01 / THE UNKNOWN` (4 asymmetrical threat cards)
  - `02 / THE NOXIS ECOSYSTEM` (12-column bento: Core, Shield, Intel, Nexus, Veil, Recovery)
  - `03 / BEYOND THE SURFACE` (capabilities bento)
  - `04 / SYSTEM IN ACTION` (4-step interactive fixture demonstration)
  - `05 / THE INTELLIGENCE ENGINE` (animated LangGraph architecture diagram matching `backend/ai/app/graph/workflow.py`)
  - `06 / PROACTIVE DEFENSE` (NOXIS Shield interactive browser mockup)
  - `07 / ENGINEERED DIFFERENTLY` (9 technology buckets)
  - `08 / CONNECTED INTELLIGENCE` (interactive synthetic NOXIS Nexus graph)
  - `09 / PRIVACY BY DESIGN` (interactive NOXIS Veil redaction demo)
  - `10 / QUESTIONS` (12 accessible FAQ accordions)
  - Final CTA & 6-column Footer

## Phase 3: Centralized API Client & Core App Shell (`frontend/src/`)
- `src/lib/api.ts`: Typed FastAPI client covering `/v1/scans`, `/v1/url/check`, `/v1/threat-feed`, `/v1/campaigns`, `/v1/patterns/search`, `/v1/privacy/*`, `/v1/identity/analyze`, `/v1/incidents*`, `/health`, `/ready` with timeouts, `AbortSignal`, and clean error handling.
- `src/lib/session.ts`: Client session & workspace state (no Clerk, no secrets).
- `src/components/AppShell.tsx`: Left sidebar (`COMMAND`, `INTELLIGENCE`, `PROTECTION`, `RECOVERY`, `SYSTEM`), top bar with backend health indicator, mobile drawer.

## Phase 4: All Application Routes
- `/login`, `/onboarding`, `/dashboard`, `/scanner`, `/investigation/[id]`, `/reports/[id]`, `/intelligence`, `/campaigns`, `/campaigns/[id]`, `/identity`, `/privacy`, `/protection`, `/incidents`, `/incidents/[id]`, `/history`, `/knowledge`, `/settings`, `/extension`.

## Phase 5: Verification & Documentation
- Run `tsc --noEmit`, `next build` in `frontend/`, and `tsc --noEmit && vite build` in `extension/`.
- Complete `docs/NOXIS_*.md` and update root `README.md`.
