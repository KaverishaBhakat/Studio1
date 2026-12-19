# NOXIS Shield — Readiness

- **Manifest**: Chrome Manifest V3 (`extension/public/manifest.json`), permissions: `declarativeNetRequest`, `storage`, `tabs`, `alarms`.
- **Enforcement**: Dynamic DNR rules (`updateDynamicRules`), smart link click interception (`content.js`), 15-minute reputation cache, offline heuristic fallback, and full-page warning interstitial (`warning.html`).
- **Privacy & Security**: Zero bundled API keys, ephemeral `chrome.storage.session` token storage, non-clickable destination display on warning pages, and backward-compatible migration from `fraudx_state_v1`.
