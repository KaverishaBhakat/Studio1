# NOXIS — Architecture

**NOXIS** (*See beyond deception. Detect. Investigate. Protect.*) consists of four coordinated layers:

1. **Frontend (`frontend/`)**: Next.js 16 App Router + TypeScript + `JetBrains Mono` + custom monochromatic brutalist CSS (`globals.css`) + `DitherCanvas` / `DotMatrix` / `ScrollFlower`.
2. **Shared UI (`packages/ui/`)**: Framework-agnostic tokens (`tokens.css`), local `JetBrainsMono-*.woff2` fonts, `NoxisLogo`, `DotMatrixHeading`, `SplitActionButton`, `BentoCard`, `SegmentedNavigation`, `SectionLabel`, `StatusIndicator`, `GrainBackground`, `DitherCanvas`, `RiskIndicator`, `EvidenceCard`, and state feedback components.
3. **NOXIS Shield (`extension/`)**: Chrome Manifest V3 extension (Vite + React + TypeScript) using `declarativeNetRequest`, `chrome.storage.local` (blocklist, reputation cache, history), `chrome.storage.session` (ephemeral device tokens), `chrome.alarms`, and link interception.
4. **Backend & Datastore (`backend/`)**:
   - `backend/ai/`: Python 3.13 FastAPI + LangGraph workflow (`validate_input -> privacy_gateway -> extraction -> parallel agents -> aggregate -> risk -> synthesis -> critic -> finalize -> persist`).
   - `backend/convex/`: Convex database, vector search, `@convex-dev/auth` username/password authentication, and signed internal HTTP callbacks.
