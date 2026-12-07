#!/usr/bin/env bash
# Copy the 11 Edge Functions and a patched router to the VM. Run on the Mac, from a Hungry checkout.
#   VM=opc@129.146.6.204 VM_KEY="$HOME/.ssh/<key>" ops/oci/hungry-prod/functions-sync.sh          # copy
#   ops/oci/hungry-prod/functions-sync.sh --build-router /tmp/router                              # build only
# The router is Supabase's own (docker/volumes/functions/main) with one change: the JWT check is skipped
# for the functions that have `verify_jwt = false` in supabase/config.toml, like the hosted platform does.
# Secrets never pass through here: they live in /opt/hungry-prod/.env.functions on the VM.
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
CONFIG="$ROOT/supabase/config.toml"
ROUTER_REF="${ROUTER_REF:-master}"
RAW="https://raw.githubusercontent.com/supabase/supabase/$ROUTER_REF/docker/volumes/functions/main"

build_router() {
  local out="$1" f
  mkdir -p "$out"
  for f in index.ts logging.ts memory-pressure.ts; do
    curl -fsSL "$RAW/$f" -o "$out/$f"
  done
  python3 -I - "$CONFIG" "$out/index.ts" <<'PY'
import re, sys
config, router = sys.argv[1], sys.argv[2]
no_jwt, current = [], None
for line in open(config, encoding="utf-8"):
    m = re.match(r"\[functions\.([a-z0-9-]+)\]", line.strip())
    if m:
        current = m.group(1)
    elif current and re.match(r"verify_jwt\s*=\s*false", line.strip()):
        no_jwt.append(current)
        current = None
if not no_jwt:
    sys.exit("no verify_jwt = false functions found in config.toml")
src = open(router, encoding="utf-8").read()
decl = "const VERIFY_JWT = Deno.env.get('VERIFY_JWT') === 'true'"
check = "if (req.method !== 'OPTIONS' && VERIFY_JWT) {"
if src.count(decl) != 1 or src.count(check) != 1:
    sys.exit("upstream router changed shape; update functions-sync.sh before using it")
names = ", ".join(repr(n) for n in sorted(no_jwt))
src = src.replace(decl, decl + "\n// Functions with verify_jwt = false in supabase/config.toml (they check their own worker token).\nconst NO_JWT_FUNCTIONS = new Set([" + names + "])")
src = src.replace(check, "if (req.method !== 'OPTIONS' && VERIFY_JWT && !NO_JWT_FUNCTIONS.has(service_name)) {")
open(router, "w", encoding="utf-8").write(src)
print("router built; verify_jwt off for: " + names)
PY
}

if [ "${1:-}" = "--build-router" ]; then
  build_router "${2:?directory for the router files}"
  exit 0
fi

: "${VM:?set VM, e.g. opc@129.146.6.204}"
: "${VM_KEY:?set VM_KEY to the ssh key file}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
build_router "$TMP/main"
SSH=(ssh -i "$VM_KEY" -o IdentitiesOnly=yes "$VM")
DEST=/opt/hungry-prod/volumes/functions
# tar over ssh: no rsync needed on the VM. The new tree is built beside the old one and swapped in.
"${SSH[@]}" "rm -rf $DEST.new && mkdir -p $DEST.new"
COPYFILE_DISABLE=1 tar --no-xattrs -C "$ROOT/supabase/functions" --exclude='main' --exclude='*.test.ts' --exclude='deno.lock' -czf - . | "${SSH[@]}" "tar -xzf - -C $DEST.new"
COPYFILE_DISABLE=1 tar --no-xattrs -C "$TMP/main" -czf - . | "${SSH[@]}" "mkdir -p $DEST.new/main && tar -xzf - -C $DEST.new/main"
"${SSH[@]}" "rm -rf $DEST.old && { [ ! -d $DEST ] || mv $DEST $DEST.old; } && mv $DEST.new $DEST && ls $DEST"
echo "copied. On the VM: cd /opt/hungry-prod && docker compose up -d --no-deps functions"
