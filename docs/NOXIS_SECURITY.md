# NOXIS — Security & Privacy Controls

- **No Clerk / No Web3 / No Blockchain**: Uses Convex Auth (`setupUsernamePassword`) and scoped `fxe1.*` device tokens.
- **Secrets Isolation**: `GEMINI_API_KEY`, `VIRUSTOTAL_API_KEY`, `GOOGLE_SAFE_BROWSING_API_KEY`, `INTERNAL_SIGNING_SECRET`, `EXTENSION_TOKEN_SECRET`, and `CONVEX_DEPLOY_KEY` remain server-side only.
- **Input & Rendering Safety**: Suspicious URLs are rendered as non-clickable text in warning interstitials and reports; raw unredacted text is never persisted in browser `localStorage` or extension `chrome.storage.local`.
