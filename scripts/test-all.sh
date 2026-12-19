#!/usr/bin/env bash
# Runs every NOXIS test layer and prints a PASS/FAIL/SKIPPED summary. Never prints secret values.
#   scripts/test-all.sh              static checks + unit tests (+ live suites if the stack is running)
#   LIVE_PROVIDERS=1 scripts/test-all.sh   also run real Gemini/Safe Browsing/VirusTotal checks (uses quota)
#   E2E=0 scripts/test-all.sh        skip the Playwright browser + extension journeys
source "$(dirname "$0")/lib.sh"
RESULTS=()
record() { RESULTS+=("$1|$2"); }
suite() { # label cmd...
  local label="$1"; shift; step "$label"
  if "$@"; then ok "$label"; record "$label" PASS; else fail "$label"; record "$label" FAIL; fi
}
skip() { warn "$1: SKIPPED ($2)"; record "$1" "SKIPPED ($2)"; }

suite "Convex typecheck" bash -c "cd '$ROOT/backend' && npx --no-install tsc --noEmit -p convex"
suite "Web typecheck" bash -c "cd '$ROOT/frontend' && npx --no-install tsc --noEmit"
suite "Shield typecheck" bash -c "cd '$ROOT/extension' && npx --no-install tsc --noEmit"
suite "Core unit tests" bash -c "cd '$ROOT/backend/ai' && .venv/bin/python -m pytest -q -m 'not integration and not live_provider' -p no:cacheprovider"
suite "Secret scan (repo + bundles)" python3 "$ROOT/scripts/secret-scan.py"

if curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$API_PORT/health" && [ "$(curl -s "http://127.0.0.1:$API_PORT/ready" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("status"))')" = "ready" ]; then
  export FRAUDX_IT_API="http://127.0.0.1:$API_PORT" FRAUDX_IT_CONVEX_URL="$(convex_url)" FRAUDX_IT_SITE_URL="$(convex_site_url)"
  if [ "$NOXIS_CONVEX" = "local" ]; then export CONVEX_AGENT_MODE=anonymous CONVEX_DEPLOYMENT=anonymous:anonymous-agent
  else
    CONVEX_DEPLOYMENT="$(env_value "$ROOT/backend/.env.local" CONVEX_DEPLOYMENT)"; export CONVEX_DEPLOYMENT; unset CONVEX_AGENT_MODE
    [ -n "$CONVEX_DEPLOYMENT" ] || warn "CONVEX_DEPLOYMENT not in backend/.env.local; CLI-based integration steps may fail"
  fi
  suite "Core live integration + journeys (real Convex, synthetic users)" bash -c "cd '$ROOT/backend/ai' && .venv/bin/python -m pytest -q -m integration -p no:cacheprovider 2>&1 | grep -vE '^\{\"ts\"' | tail -15; exit \${PIPESTATUS[0]}"
  if [ "${LIVE_PROVIDERS:-0}" = "1" ]; then
    suite "Live provider checks (Gemini, Safe Browsing, VirusTotal)" bash -c "cd '$ROOT/backend/ai' && .venv/bin/python -m pytest -q -m live_provider -p no:cacheprovider"
  else skip "Live provider checks" "set LIVE_PROVIDERS=1; consumes API quota"; fi
  if [ "${E2E:-1}" = "1" ]; then
    WEB="${E2E_WEB_URL:-http://localhost:$WEB_PORT}"
    if curl -fsS -o /dev/null --max-time 5 "$WEB/login"; then
      suite "Shield e2e build" bash -c "cd '$ROOT/extension' && VITE_API_BASE_URL='http://127.0.0.1:$API_PORT' VITE_DASHBOARD_URL='$WEB' npx --no-install vite build --outDir dist-e2e --emptyOutDir >/dev/null"
      suite "Browser journeys (web + extension, Playwright)" bash -c "cd '$ROOT/e2e' && E2E_WEB_URL='$WEB' E2E_API_URL='http://127.0.0.1:$API_PORT' E2E_EXTENSION_DIR='$ROOT/extension/dist-e2e' npx --no-install playwright test"
    else skip "Browser journeys" "NOXIS Web not reachable at $WEB"; fi
  else skip "Browser journeys" "E2E=0"; fi
else
  skip "Live integration, journeys, e2e" "NOXIS Core not ready on :$API_PORT (scripts/start-dev.sh)"
fi

step "Summary"
fails=0
for r in "${RESULTS[@]}"; do
  label="${r%%|*}"; status="${r#*|}"
  case "$status" in PASS) ok "$label: PASS";; FAIL) fail "$label: FAIL"; fails=1;; *) warn "$label: $status";; esac
done
exit $fails
