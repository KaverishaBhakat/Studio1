#!/usr/bin/env bash
# Production builds: Convex typecheck, NOXIS Web (next build), NOXIS Shield (tsc + vite), backend import check.
# Uses each package's own env files; override NEXT_PUBLIC_* / VITE_* in the environment for other targets.
source "$(dirname "$0")/lib.sh"
rc=0
run() { local label="$1"; shift; step "$label"; if "$@"; then ok "$label"; else fail "$label"; rc=1; fi; }
run "Convex typecheck" bash -c "cd '$ROOT/backend' && npx --no-install tsc --noEmit -p convex"
run "NOXIS Core import check" bash -c "cd '$ROOT/backend/ai' && .venv/bin/python -c 'import app.main' "
run "NOXIS Web typecheck" bash -c "cd '$ROOT/frontend' && npx --no-install tsc --noEmit"
run "NOXIS Web build" bash -c "cd '$ROOT/frontend' && npx --no-install next build"
run "NOXIS Shield build" bash -c "cd '$ROOT/extension' && npm run -s build"
step "Secret scan of build outputs"
if python3 "$ROOT/scripts/secret-scan.py" "$ROOT/frontend/.next/static" "$ROOT/extension/dist"; then ok "no secret values in bundles"; else fail "secret values found in bundles"; rc=1; fi
exit $rc
