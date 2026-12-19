#!/usr/bin/env bash
# Reports the health of each NOXIS component. Exit 0 only if NOXIS Core is ready.
source "$(dirname "$0")/lib.sh"
QUIET=0; [ "${1:-}" = "--quiet" ] && QUIET=1
rc=0
say() { [ $QUIET -eq 1 ] && [ "$1" = ok ] && return 0; "$@"; }

CU="$(convex_url)"
if curl -fsS -o /dev/null --max-time 3 "$CU/version" 2>/dev/null || curl -sS -o /dev/null --max-time 3 "$CU" 2>/dev/null; then say ok "Convex reachable ($NOXIS_CONVEX)"; else say fail "Convex unreachable ($NOXIS_CONVEX)"; rc=1; fi

if curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$API_PORT/health"; then say ok "NOXIS Core /health"; else say fail "NOXIS Core not running on :$API_PORT"; exit 1; fi
READY="$(curl -sS --max-time 10 "http://127.0.0.1:$API_PORT/ready")"
python3 - "$READY" "$QUIET" <<'PY' || rc=1
import json, sys
d = json.loads(sys.argv[1] or "{}"); q = sys.argv[2] == "1"; c = d.get("checks", {})
def line(okay, msg):
    if okay and q: return
    print(("\033[32m✓\033[0m " if okay else "\033[31m✗\033[0m ") + msg)
line(c.get("convex") == "ok", f"Core -> Convex: {c.get('convex')}")
line(c.get("convexFunctions") == "deployed", f"Convex functions: {c.get('convexFunctions')}")
g = c.get("gemini")
line(g in ("ok", "configured"), f"Gemini: {g}" + (" (Google rejected the API key: create a new one and update backend/ai/.env)" if g == "invalid_key" else ""))
line(c.get("reputationProvider") not in (None, "", "none"), f"Reputation provider: {c.get('reputationProvider')} (secondary: {c.get('reputationSecondary') or 'none'})")
line(bool(c.get("privacyEngine")), f"Privacy engine: {c.get('privacyEngine')}")
line(d.get("status") == "ready", f"Overall: {d.get('status')}")
sys.exit(0 if d.get("status") == "ready" else 1)
PY

if curl -fsS -o /dev/null --max-time 5 "http://localhost:$WEB_PORT/login"; then say ok "NOXIS Web :$WEB_PORT"; else say warn "NOXIS Web not reachable on :$WEB_PORT"; fi
pre="$(curl -s -o /dev/null -D - -X OPTIONS "http://127.0.0.1:$API_PORT/v1/scans" -H "Origin: http://localhost:$WEB_PORT" -H 'Access-Control-Request-Method: POST' | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}')"
if [ "$pre" = "http://localhost:$WEB_PORT" ]; then say ok "CORS allows web origin explicitly"; else say warn "CORS: web origin http://localhost:$WEB_PORT not allowed (ALLOWED_ORIGINS)"; fi
if [ -f "$ROOT/extension/dist/manifest.json" ]; then say ok "Extension build present (extension/dist)"; else say warn "Extension not built"; fi
exit $rc
