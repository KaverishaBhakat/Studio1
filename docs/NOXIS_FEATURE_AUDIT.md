# NOXIS — Feature Audit

**Platform:** NOXIS — Agentic AI Digital Trust & Safety Platform  
**Tagline:** See beyond deception. (`Detect. Investigate. Protect.`)

## 1. Repository Audit Summary

| Area | Current State | Classification | Notes |
| --- | --- | --- | --- |
| **Backend (`backend/ai/`)** | FastAPI + LangGraph (`START -> validate_input -> privacy_gateway -> extraction -> router -> [social_engineering, financial, domain_identity, reputation, privacy_guardian, retrieval] -> aggregate -> risk -> synthesis -> critic -> finalize -> persist`) | `IMPLEMENTED AND TESTED` | All `/v1/scans`, `/v1/url/check`, `/v1/threat-feed`, `/v1/extension/*`, `/v1/campaigns*`, `/v1/patterns/search`, `/v1/privacy/*`, `/v1/identity/analyze`, `/v1/incidents*`, `/health`, `/ready` endpoints exist. |
| **Database & Auth (`backend/convex/`)** | Convex schema (19 tables), `@convex-dev/auth` username+password, vector index, device sessions, threat indicators, campaigns | `IMPLEMENTED AND TESTED` | No Clerk, no Web3. |
| **Shared UI (`packages/ui/`)** | `tokens.css`, local `JetBrainsMono-400..700.woff2`, `Logo`, `DotMatrixHeading`, `SplitActionButton`, `BentoCard`, `SegmentedNavigation`, `SectionLabel`, `StatusIndicator`, `GrainBackground`, `DitherCanvas` | `IMPLEMENTED AND TESTED` | Extracted directly from `frontend/` landing page. Needs NOXIS rebranding and additional shared operational components (`NoxisLogo`, `RiskIndicator`, `EvidenceCard`, `EmptyState`, `LoadingState`, `ErrorState`). |
| **Frontend Landing (`frontend/`)** | Sentra landing page (`Navbar`, `Hero`, `About` with `ScrollFlower`, `FeatureCards` with `DotMatrix` & `DitherCanvas`) | `PARTIALLY IMPLEMENTED` | Preserves visual source of truth; needs NOXIS rebranding and full product ecosystem, architecture, interactive demo, NOXIS Shield/Nexus/Veil showcases, FAQ, and footer sections. |
| **Frontend App Routes (`frontend/src/app/`)** | Only `/` exists | `NOT IMPLEMENTED` | Requires `/login`, `/onboarding`, `/dashboard`, `/scanner`, `/investigation/[id]`, `/reports/[id]`, `/intelligence`, `/campaigns`, `/campaigns/[id]`, `/identity`, `/privacy`, `/protection`, `/incidents`, `/incidents/[id]`, `/history`, `/knowledge`, `/settings`, `/extension`, plus centralized FastAPI client. |
| **Browser Extension (`extension/`)** | Manifest V3 Vite + React + TS extension (`popup.html`, `warning.html`, `scanner.html`, `history.html`, `settings.html`, `background.js`, `content.js`) | `IMPLEMENTED AND TESTED` | Needs rebranding from FRAUDX to **NOXIS Shield** while preserving backward-compatible `chrome.storage` keys (`fraudx_state_v1` migration) and DNR enforcement. |

## 2. Rebranding Targets

- `Sentra` → `NOXIS` in `frontend/package.json`, `frontend/src/app/layout.tsx`, `frontend/src/components/*`, `frontend/README.md`
- `FRAUDX` / `FraudX` → `NOXIS` / `NOXIS Shield` in `extension/package.json`, `extension/public/manifest.json`, `extension/*.html`, `extension/src/**/*`, `backend/README.md`, `README.md`, `.env.example`
- Internal identifiers preserved for backward compatibility: `x-fraudx-*` internal HMAC headers, `fxe1.*` extension token prefix, and `fraudx_state_v1` storage migration.
