# NOXIS — API Integration

Centralized typed client in `frontend/src/lib/api.ts` targeting `NEXT_PUBLIC_API_BASE_URL` (default `http://localhost:8000`) with `AbortController` timeouts and structured `ApiError` handling:

- `GET /health`, `GET /ready`
- `POST /v1/scans`, `GET /v1/scans`, `GET /v1/scans/{id}`, `GET /v1/scans/{id}/findings`, `GET /v1/scans/{id}/events`, `GET /v1/scans/{id}/report`, `DELETE /v1/scans/{id}`
- `POST /v1/url/check`, `GET /v1/threat-feed`
- `GET /v1/campaigns`, `GET /v1/campaigns/{id}/graph`, `POST /v1/patterns/search`
- `POST /v1/privacy/analyze`, `POST /v1/privacy/redact`, `POST /v1/identity/analyze`
- `POST /v1/incidents`, `GET /v1/incidents/{id}`
