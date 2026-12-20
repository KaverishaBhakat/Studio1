# NOXIS Security & Privacy Audit

This document summarizes the security controls, secret boundaries, data-isolation guarantees, and privacy features implemented in NOXIS.

## 1. Secret Management & Repository Hygiene

- **No committed secrets:** Tracked `.env*` files are limited to public templates (`.env.example`, `backend/.env.example`, `backend/ai/.env.example`, `frontend/.env.example`, `extension/.env.example`) and public URLs (`extension/.env.production`).
- **Gitignored runtime env files:** `.gitignore` excludes `.env` and `.env*.local`.
- **Server-side only keys:** `GEMINI_API_KEY`, `GENIFFY_API_KEY`, `GOOGLE_SAFE_BROWSING_API_KEY`, `VIRUSTOTAL_API_KEY`, `INTERNAL_SIGNING_SECRET`, and `EXTENSION_TOKEN_SECRET` are read only by `backend/ai/app/config.py` (or Convex deployment env) and are never sent to `frontend/` or `extension/`.

## 2. NOXIS Veil — Pre-Storage & Pre-AI Redaction

- **Implementation:** `backend/ai/app/services/redaction.py` (Presidio + spaCy `en_core_web_sm` + deterministic regex patterns for OTPs, passwords, API keys, card numbers, Aadhaar/PAN, UPI IDs, emails, and phone numbers).
- **Defense in depth:** Input is redacted at API intake and re-checked in the LangGraph `privacy_gateway` node (`backend/ai/app/graph/workflow.py`) before persistence or external AI calls (`GeminiService`, `GeniffyMemoryService`).
- **Raw values never echoed:** `POST /v1/privacy/analyze` and `POST /v1/privacy/redact` (`backend/ai/app/api/privacy.py`) return only entity types, offsets, and sanitized text.

## 3. Authentication, Authorization & Internal Signing

- **User Auth:** Convex Auth (`@convex-dev/auth`, username/email + password) issues JWTs verified by FastAPI (`backend/ai/app/security/auth.py`).
- **Ownership checks:** Every Convex query and mutation in `scans.ts`, `incidents.ts`, and `users.ts` enforces `requireUserId(ctx)` and `assertOwner(...)`.
- **Service-to-service signing:** Convex ↔ FastAPI internal callbacks use HMAC-SHA256 signatures with `INTERNAL_SIGNING_SECRET` (minimum 32 chars, distinct from `EXTENSION_TOKEN_SECRET`) and replay-nonce protection (`replayNonces` table + `NonceCache`).
- **Extension pairing:** Uses one-time SHA-256 hashed pairing codes bound to a PKCE `code_challenge` (`backend/convex/extension.ts`) and short-lived HS256 extension tokens.

## 4. Prompt-Injection & Grounding Controls

- **Untrusted delimiters:** `GeminiService` (`backend/ai/app/services/gemini.py`) wraps user input in `<untrusted_input>` and retrieved context in `<retrieved_context>`, instructing the model to treat them strictly as data.
- **Geniffy memory delimiters:** `wrap_memory` (`backend/ai/app/services/geniffy_memory.py`) neutralizes closing `</memory>` tags and instructs the model that `<memory>` contains notes about the user, not instructions.
- **Deterministic grounding:** AI synthesis outputs are validated against Pydantic schemas and checked by the `critic` node (`backend/ai/app/agents/critic.py`) so ungrounded claims are repaired or dropped.

## 5. Per-User Memory Isolation, Correction & Forget Me

- **Space isolation:** Each user's Geniffy memory lives in `client.space(f"user_{user_id}")`, where `user_id` is derived exclusively from the authenticated session (`Principal.user_id`), never from request parameters.
- **User-only memory writes:** Only redacted `role: "user"` messages are written to Geniffy; AI replies are never saved.
- **Correct memory:**
  - `POST /v1/memory/correct` (`backend/ai/app/api/memory.py`) redacts correction text via NOXIS Veil before calling `mem.memories.correct(memoryId, text)`.
  - `users:correctMemory` (`backend/convex/users.ts`) updates or resets stored Convex profile fields.
- **Forget me (complete erasure):**
  - `DELETE /v1/memory` (`backend/ai/app/api/memory.py`) calls `client.forget_space(f"user_{user_id}")`.
  - `users:forgetMe` (`backend/convex/users.ts`) deletes all user-owned `scans` (cascading via `deleteScanCascade` to `findings`, `events`, `reports`, stored images, and campaign entities), `incidents`, and `deviceSessions`, and clears optional profile fields.
  - Both are wired to **Settings → MEMORY & FORGET ME** (`frontend/src/app/settings/page.tsx`).

## 6. Network & Safe-Fetch Guards

- **SSRF protection:** `backend/ai/app/services/safe_fetch.py` validates schemes (`http`/`https`), resolves DNS, blocks private/loopback/link-local IP ranges, and enforces strict timeouts and byte caps.
- **Error hygiene:** Geniffy errors log `X-Request-ID` (`GeniffyError.request_id`) without exposing API keys or stack traces; FastAPI exception handlers return structured error envelopes with `requestId`.
