#!/usr/bin/env bash
# One-time developer setup: tools check, dependencies, env templates. Idempotent; never overwrites env files.
source "$(dirname "$0")/lib.sh"
set -e

step "Tooling"
have node || die "Node.js 20+ is required"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || die "Node.js 20+ required (found $(node -v))"
ok "node $(node -v)"
PY="${PYTHON:-}"
for c in python3.13 python3.12 python3.11 python3; do
  if [ -z "$PY" ] && have "$c" && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)'; then PY="$c"; fi
done
[ -n "$PY" ] || die "Python 3.11+ is required"
ok "python $("$PY" -V 2>&1)"

step "Node dependencies"
for d in backend frontend extension e2e; do
  if [ -f "$ROOT/$d/package-lock.json" ]; then (cd "$ROOT/$d" && npm ci --no-audit --no-fund --loglevel=error); else (cd "$ROOT/$d" && npm install --no-audit --no-fund --loglevel=error); fi
  ok "$d"
done

step "Python environment (backend/ai/.venv)"
cd "$ROOT/backend/ai"
[ -x .venv/bin/python ] || "$PY" -m venv .venv
.venv/bin/pip install -q --upgrade pip
.venv/bin/pip install -q -r requirements-dev.txt
ok "requirements installed"

step "Environment files (copied from .env.example only when missing)"
copy_if_missing() { if [ -f "$2" ]; then ok "$2 exists (kept)"; else cp "$1" "$2"; warn "created $2 from template: fill in values"; fi; }
copy_if_missing "$ROOT/backend/ai/.env.example" "$ROOT/backend/ai/.env"
copy_if_missing "$ROOT/frontend/.env.example" "$ROOT/frontend/.env.local"
copy_if_missing "$ROOT/extension/.env.example" "$ROOT/extension/.env.local"

step "Required variables (names only)"
missing=0
for v in INTERNAL_SIGNING_SECRET EXTENSION_TOKEN_SECRET; do
  if env_has "$ROOT/backend/ai/.env" "$v"; then ok "backend/ai/.env: $v set"; else fail "backend/ai/.env: $v missing (generate: openssl rand -hex 32)"; missing=1; fi
done
for v in GEMINI_API_KEY GOOGLE_SAFE_BROWSING_API_KEY VIRUSTOTAL_API_KEY; do
  if env_has "$ROOT/backend/ai/.env" "$v"; then ok "backend/ai/.env: $v set"; else warn "backend/ai/.env: $v not set (feature runs degraded, never 'safe')"; fi
done
[ "$missing" -eq 0 ] || die "Fill in the missing variables, then re-run."

step "Playwright browser (for e2e)"
(cd "$ROOT/e2e" && npx --no-install playwright install chromium >/dev/null 2>&1) && ok "chromium installed" || warn "playwright browser install failed (e2e only)"

printf '\nSetup complete. Next: scripts/start-dev.sh\n'
