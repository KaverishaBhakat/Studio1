#!/usr/bin/env bash
# Start the local NOXIS stack: Convex -> NOXIS Core (FastAPI) -> NOXIS Web -> NOXIS Shield build.
#   scripts/start-dev.sh            start (skips anything already listening on its port)
#   scripts/start-dev.sh --seed     also seed the knowledge base (idempotent)
#   scripts/start-dev.sh stop       stop only the processes this script started
# Env: NOXIS_CONVEX=local|cloud (default local), WEB_PORT (3000), API_PORT (8000), WEB_MODE=dev|prod (dev)
source "$(dirname "$0")/lib.sh"
mkdir -p "$RUN_DIR"
WEB_MODE="${WEB_MODE:-dev}"

stop_all() {
  for name in web api convex; do
    f="$RUN_DIR/$name.pid"
    if [ -f "$f" ]; then
      pid="$(cat "$f")"
      if kill -0 "$pid" 2>/dev/null; then pkill -TERM -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null; ok "stopped $name (pid $pid)"; else warn "$name (pid $pid) was not running"; fi
      rm -f "$f"
    fi
  done
}
if [ "${1:-}" = "stop" ]; then stop_all; exit 0; fi
SEED=0; [ "${1:-}" = "--seed" ] && SEED=1

wait_for() { # url seconds label
  local i=0; while [ $i -lt "$2" ]; do curl -fsS -o /dev/null "$1" 2>/dev/null && return 0; sleep 1; i=$((i + 1)); done; return 1; }
start_bg() { # name dir logfile cmd...   (exec so the pid is the service; own redirects so no pipe is held)
  local name="$1" dir="$2" log="$3"; shift 3
  ( cd "$dir" && exec nohup "$@" ) >"$log" 2>&1 </dev/null &
  echo $! >"$RUN_DIR/$name.pid"
}

[ -f "$ROOT/backend/ai/.env" ] || die "backend/ai/.env missing: run scripts/setup-dev.sh"
CONVEX_URL_V="$(convex_url)"; CONVEX_SITE_V="$(convex_site_url)"
[ -n "$CONVEX_URL_V" ] || die "No Convex URL (NOXIS_CONVEX=$NOXIS_CONVEX)"

step "Convex ($NOXIS_CONVEX)"
if [ "$NOXIS_CONVEX" = "local" ]; then
  if port_busy "$CONVEX_PORT"; then ok "Convex already listening on :$CONVEX_PORT"
  else
    [ -f "$LOCAL_CONVEX_ENV_FILE" ] || printf 'CONVEX_DEPLOYMENT=anonymous:anonymous-agent\n' >"$LOCAL_CONVEX_ENV_FILE"
    # The Convex CLI rewrites backend/.env.local to point at the local deployment; keep the user's file intact.
    cp -p "$ROOT/backend/.env.local" "$RUN_DIR/backend.env.local.bak" 2>/dev/null || true
    start_bg convex "$ROOT/backend" "$RUN_DIR/convex.log" env CONVEX_AGENT_MODE=anonymous CONVEX_DEPLOYMENT=anonymous:anonymous-agent npx --no-install convex dev --tail-logs disable
    wait_for "$CONVEX_URL_V/version" 90 || die "Convex did not start (see $RUN_DIR/convex.log)"
    ok "Convex local backend on $CONVEX_URL_V"
  fi
  # Wait until functions are pushed.
  for i in $(seq 1 90); do
    out="$(curl -s -X POST "$CONVEX_URL_V/api/query" -H 'content-type: application/json' -d '{"path":"users:me","args":{},"format":"json"}')"
    case "$out" in *"Could not find"*|"") sleep 1 ;; *) break ;; esac
  done
  case "$out" in *"Could not find"*|"") die "Convex functions not deployed (see $RUN_DIR/convex.log)";; esac
  ok "Convex functions deployed"
  if [ -f "$RUN_DIR/backend.env.local.bak" ] && ! cmp -s "$RUN_DIR/backend.env.local.bak" "$ROOT/backend/.env.local"; then
    cp -p "$RUN_DIR/backend.env.local.bak" "$ROOT/backend/.env.local"; ok "restored backend/.env.local (Convex CLI had rewritten it)"
  fi
  # Server-side secrets go in via stdin, never argv or logs.
  env_value "$ROOT/backend/ai/.env" INTERNAL_SIGNING_SECRET | convex_cli env set INTERNAL_SIGNING_SECRET >/dev/null 2>&1 \
    && ok "Convex INTERNAL_SIGNING_SECRET synced from backend/ai/.env" || warn "could not set INTERNAL_SIGNING_SECRET on Convex"
  printf 'http://127.0.0.1:%s' "$API_PORT" | convex_cli env set BACKEND_URL >/dev/null 2>&1 && ok "Convex BACKEND_URL set" || warn "could not set BACKEND_URL"
else
  ok "Using cloud deployment from backend/.env.local"
fi

step "NOXIS Core (FastAPI :$API_PORT)"
# The started web port plus :3000, so an existing `npm run dev` in frontend/ keeps working too.
ORIGINS="http://localhost:$WEB_PORT,http://127.0.0.1:$WEB_PORT"
[ "$WEB_PORT" = "3000" ] || ORIGINS="$ORIGINS,http://localhost:3000,http://127.0.0.1:3000"
if port_busy "$API_PORT"; then ok "already listening on :$API_PORT (not restarted)"
else
  start_bg api "$ROOT/backend/ai" "$RUN_DIR/api.log" env CONVEX_URL="$CONVEX_URL_V" CONVEX_SITE_URL="$CONVEX_SITE_V" ALLOWED_ORIGINS="$ORIGINS" \
    .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT"
  wait_for "http://127.0.0.1:$API_PORT/health" 60 || die "API did not start (see $RUN_DIR/api.log)"
  ok "http://127.0.0.1:$API_PORT"
fi

if [ "$SEED" -eq 1 ]; then
  step "Seed knowledge base"
  (cd "$ROOT/backend/ai" && CONVEX_URL="$CONVEX_URL_V" CONVEX_SITE_URL="$CONVEX_SITE_V" .venv/bin/python -m scripts.seed) | tail -5
fi

step "NOXIS Web (:$WEB_PORT, $WEB_MODE)"
WEB_ENV=(NEXT_PUBLIC_CONVEX_URL="$CONVEX_URL_V" NEXT_PUBLIC_API_BASE_URL="http://127.0.0.1:$API_PORT" NEXT_PUBLIC_APP_URL="http://localhost:$WEB_PORT")
if port_busy "$WEB_PORT"; then warn ":$WEB_PORT is in use by another process (left alone). Use WEB_PORT=3001 to run a second copy."
else
  if [ "$WEB_MODE" = "prod" ]; then
    (cd "$ROOT/frontend" && env "${WEB_ENV[@]}" npx --no-install next build >"$RUN_DIR/web-build.log" 2>&1) || die "next build failed (see $RUN_DIR/web-build.log)"
    start_bg web "$ROOT/frontend" "$RUN_DIR/web.log" env "${WEB_ENV[@]}" npx --no-install next start -p "$WEB_PORT"
  else
    start_bg web "$ROOT/frontend" "$RUN_DIR/web.log" env "${WEB_ENV[@]}" npx --no-install next dev -p "$WEB_PORT"
  fi
  wait_for "http://localhost:$WEB_PORT/login" 120 || die "web did not start (see $RUN_DIR/web.log)"
  ok "http://localhost:$WEB_PORT"
fi

step "NOXIS Shield (extension build)"
(cd "$ROOT/extension" && VITE_API_BASE_URL="http://localhost:$API_PORT" VITE_DASHBOARD_URL="http://localhost:$WEB_PORT" npm run -s build >"$RUN_DIR/extension-build.log" 2>&1) \
  && ok "extension/dist built (load unpacked in chrome://extensions)" || warn "extension build failed (see $RUN_DIR/extension-build.log)"

step "Health"
WEB_PORT="$WEB_PORT" "$ROOT/scripts/health-check.sh" || warn "some checks reported problems (see above)"

printf '\n%sNOXIS is running.%s Web http://localhost:%s · API http://127.0.0.1:%s · Convex %s\nLogs: %s   Stop: scripts/start-dev.sh stop\n' "$B" "$N" "$WEB_PORT" "$API_PORT" "$CONVEX_URL_V" "$RUN_DIR"
