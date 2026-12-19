# NOXIS — Frontend & Shield Readiness

## Frontend (`frontend/`)
- `IMPLEMENTED AND TESTED` (TypeScript + Production Next.js Build): All 19 routes (`/`, `/login`, `/onboarding`, `/dashboard`, `/scanner`, `/investigation/[id]`, `/reports/[id]`, `/intelligence`, `/campaigns`, `/campaigns/[id]`, `/identity`, `/privacy`, `/protection`, `/incidents`, `/incidents/[id]`, `/history`, `/knowledge`, `/settings`, `/extension`) compile and render cleanly.
- `IMPLEMENTED BUT NOT VERIFIED` (Live Backend E2E): Live FastAPI/Convex end-to-end execution requires starting `npx convex dev` + `uvicorn app.main:app --port 8000` with configured `.env.local` / `backend/ai/.env`.

## NOXIS Shield (`extension/`)
- `IMPLEMENTED AND TESTED` (TypeScript + Vite MV3 Build): `extension/dist/` includes `manifest.json`, `icon-{16,48,128}.png`, local `JetBrainsMono-*.woff2`, `background.js`, `content.js`, and all 5 HTML pages (`popup.html`, `warning.html`, `scanner.html`, `history.html`, `settings.html`).
- Backward-compatible storage migration from `fraudx_state_v1` / `fraudx_ext_token` to `noxis_shield_state_v1` / `noxis_ext_token` is implemented in `extension/src/background/serviceWorker.ts`.
