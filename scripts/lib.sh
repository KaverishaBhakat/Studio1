#!/usr/bin/env bash
# Shared helpers for NOXIS dev scripts. macOS bash 3.2 compatible. Never prints secret values.
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT/.noxis-run"            # pids + logs for start-dev.sh (gitignored)
API_PORT="${API_PORT:-8000}"
WEB_PORT="${WEB_PORT:-3000}"
CONVEX_PORT="${CONVEX_PORT:-3210}"
# NOXIS_CONVEX=local (default): anonymous local Convex backend, pointer kept in backend/.env.dev.local.
# NOXIS_CONVEX=cloud: the deployment named in backend/.env.local (must have functions pushed).
NOXIS_CONVEX="${NOXIS_CONVEX:-local}"
LOCAL_CONVEX_ENV_FILE="$ROOT/backend/.env.dev.local"

if [ -t 1 ]; then G=$'\033[32m'; R=$'\033[31m'; Y=$'\033[33m'; B=$'\033[1m'; N=$'\033[0m'; else G=; R=; Y=; B=; N=; fi
ok()   { printf '%s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*"; }
fail() { printf '%s✗%s %s\n' "$R" "$N" "$*"; }
step() { printf '\n%s== %s%s\n' "$B" "$*" "$N"; }
die()  { fail "$*"; exit 1; }

have() { command -v "$1" >/dev/null 2>&1; }
port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# env_has FILE VAR -> 0 if VAR is set to a non-empty value in FILE (value never printed)
env_has() { [ -f "$1" ] && grep -Eq "^[[:space:]]*$2[[:space:]]*=[[:space:]]*\"?[^\"[:space:]#]" "$1"; }
# env_value FILE VAR -> prints the value; only ever use inside a pipe or $(...) that is not echoed
env_value() { [ -f "$1" ] && sed -nE "s/^[[:space:]]*$2[[:space:]]*=[[:space:]]*\"?([^\"#]*)\"?.*$/\1/p" "$1" | tail -1 | sed -E 's/[[:space:]]+$//'; }

convex_cli() {
  # Runs the Convex CLI against the selected deployment from backend/.
  if [ "$NOXIS_CONVEX" = "local" ]; then
    (cd "$ROOT/backend" && CONVEX_AGENT_MODE=anonymous npx --no-install convex "$@" --env-file "$LOCAL_CONVEX_ENV_FILE")
  else
    (cd "$ROOT/backend" && npx --no-install convex "$@")
  fi
}

convex_url() {
  if [ "$NOXIS_CONVEX" = "local" ]; then echo "http://127.0.0.1:${CONVEX_PORT}"; else env_value "$ROOT/backend/.env.local" CONVEX_URL; fi
}
convex_site_url() {
  if [ "$NOXIS_CONVEX" = "local" ]; then echo "http://127.0.0.1:$((CONVEX_PORT + 1))"; else
    local u; u="$(convex_url)"; echo "${u%.convex.cloud}.convex.site"; fi
}
