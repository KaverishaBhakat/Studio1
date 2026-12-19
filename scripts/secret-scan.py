#!/usr/bin/env python3
"""Search files for the literal values of secrets defined in the local env files.

Prints only variable names and file paths, never values. With no arguments it scans
every git-tracked or untracked-but-not-ignored file plus frontend/.next/static and
extension/dist. Exit 1 if any secret value is found outside its own env file.
"""
import os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV_FILES = ["backend/ai/.env", "backend/.env.local", "backend/.env.dev.local", "frontend/.env.local", "extension/.env.local"]
SENSITIVE = ("KEY", "SECRET", "TOKEN", "PASSWORD", "PRIVATE", "JWKS")

secrets = {}
for rel in ENV_FILES:
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        continue
    for line in open(p, encoding="utf-8", errors="ignore"):
        m = re.match(r'\s*([A-Z0-9_]+)\s*=\s*"?([^"\n#]*)"?', line)
        if m and any(t in m.group(1) for t in SENSITIVE) and len(m.group(2).strip()) >= 12:
            secrets[m.group(1)] = m.group(2).strip()

targets = []
if len(sys.argv) > 1:
    for d in sys.argv[1:]:
        for r, _, fs in os.walk(d):
            targets += [os.path.join(r, f) for f in fs]
else:
    out = subprocess.run(["git", "ls-files", "-co", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True).stdout.split("\n")
    targets = [os.path.join(ROOT, f) for f in out if f and f not in ENV_FILES]
    for d in ("frontend/.next/static", "extension/dist"):
        for r, _, fs in os.walk(os.path.join(ROOT, d)):
            targets += [os.path.join(r, f) for f in fs]

hits = {}
for f in targets:
    try:
        data = open(f, "rb").read()
    except OSError:
        continue
    for k, v in secrets.items():
        if v.encode() in data:
            hits.setdefault(k, []).append(os.path.relpath(f, ROOT))
print(f"secret variables checked: {', '.join(sorted(secrets)) or 'none found'}; files scanned: {len(targets)}")
for k, fs in hits.items():
    print(f"FOUND value of {k} in: {', '.join(sorted(set(fs))[:20])}")
sys.exit(1 if hits else 0)
