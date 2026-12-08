#!/usr/bin/env bash
# Point the app's PRODUCTION config at the self-hosted stack. Run from the repo root at cutover time,
# on a branch, then open a PR. Nothing here touches the VM or hosted Supabase.
#   NEW_URL   public API address       (default https://api.usehungry.com)
#   ANON_KEY  the VM's public anon key (required; public by design, every app copy carries it)
# It swaps the old hosted-prod URL and anon key (read from .env.production) in .env.production and
# eas.json. That covers the `production` and `development` build profiles, which both used hosted prod.
# INCLUDE_STAGING=1 also moves the staging profiles (preview, internal-alpha, and .env.staging if
# present) to the same stack. Use it while the VM is the only working backend: those builds then see
# the prod data and prod accounts.
set -euo pipefail

NEW_URL="${NEW_URL:-https://api.usehungry.com}"
: "${ANON_KEY:?ANON_KEY is not set}"
[[ "$NEW_URL" =~ ^https://[a-z0-9.-]+$ ]] || { echo "NEW_URL must be an https origin with no path" >&2; exit 1; }
[[ "$ANON_KEY" =~ ^eyJ[A-Za-z0-9._-]+$ ]] || { echo "ANON_KEY does not look like a JWT" >&2; exit 1; }
[ -f .env.production ] && [ -f eas.json ] || { echo "run from the repo root" >&2; exit 1; }

NEW_URL="$NEW_URL" ANON_KEY="$ANON_KEY" python3 - <<'PY'
import os, re, sys
new_url, new_key = os.environ["NEW_URL"], os.environ["ANON_KEY"]
env = open(".env.production").read()
old_url = re.search(r"^EXPO_PUBLIC_SUPABASE_URL=(\S+)$", env, re.M).group(1)
old_key = re.search(r"^EXPO_PUBLIC_SUPABASE_ANON_KEY=(\S+)$", env, re.M).group(1)
if old_url == new_url and old_key == new_key:
    print("already switched"); sys.exit(0)
for path in (".env.production", "eas.json"):
    text = open(path).read()
    n = text.count(old_url) + text.count(old_key)
    text = text.replace(old_url, new_url).replace(old_key, new_key)
    open(path, "w").write(text)
    print(f"{path}: {n} replacement(s)")
PY
if [ "${INCLUDE_STAGING:-0}" = "1" ]; then
NEW_URL="$NEW_URL" ANON_KEY="$ANON_KEY" python3 - <<'PY'
import json, os
new_url, new_key = os.environ["NEW_URL"], os.environ["ANON_KEY"]
env = json.load(open("eas.json"))["build"]["preview"]["env"]
old_url, old_key = env["EXPO_PUBLIC_SUPABASE_URL"], env["EXPO_PUBLIC_SUPABASE_ANON_KEY"]
for path in ("eas.json", ".env.staging"):
    if not os.path.exists(path):
        continue
    text = open(path).read()
    n = text.count(old_url) + text.count(old_key)
    open(path, "w").write(text.replace(old_url, new_url).replace(old_key, new_key))
    print(f"{path}: {n} staging replacement(s)")
PY
fi
git --no-pager diff --stat -- .env.production .env.staging eas.json
