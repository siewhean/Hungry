#!/usr/bin/env bash
# Switch Google sign-in on for the self-hosted GoTrue on the VM, from the Mac. The client secret is typed here
# with no echo and goes to the VM over ssh stdin: it is never printed, logged or put on a command line.
#   VM=opc@129.146.6.204 VM_KEY="$HOME/.ssh/<key>" ops/oci/hungry-prod/google-signin.sh
# Needs a Google Cloud "Web application" OAuth client whose Authorised redirect URIs include
#   https://api.usehungry.com/auth/v1/callback
# Press Enter on a prompt to keep the value already on the VM. Safe to run again.
set -euo pipefail
ENV_FILE="${ENV_FILE:-/opt/hungry-prod/.env}"
STACK_DIR="${STACK_DIR:-/opt/hungry-prod}"

remote() {
  if [ -n "${REMOTE_TEST:-}" ]; then bash -c "$1"; else
    : "${VM:?set VM, e.g. opc@129.146.6.204}" "${VM_KEY:?set VM_KEY to the ssh key file}"
    ssh -i "$VM_KEY" -o IdentitiesOnly=yes "$VM" "$1"
  fi
}

# set_var NAME VALUE: replace or add NAME=VALUE in the stack .env (value goes over stdin, any characters).
set_var() {
  printf '%s' "$2" | remote "k='$1'; v=\$(cat); f='$ENV_FILE'; umask 077; touch \"\$f\"; { grep -v \"^\$k=\" \"\$f\" || true; printf '%s=%s\n' \"\$k\" \"\$v\"; } > \"\$f.tmp\" && mv \"\$f.tmp\" \"\$f\" && chmod 600 \"\$f\""
}

read -r -p "Google client ID (ends .apps.googleusercontent.com) [Enter to keep]: " client_id
if [ -n "$client_id" ]; then
  case "$client_id" in
    *.apps.googleusercontent.com) set_var GOOGLE_CLIENT_ID "$client_id" ;;
    *) echo "That does not look like a Google client ID; nothing changed." >&2; exit 1 ;;
  esac
fi
read -rs -p "Google client secret [Enter to keep]: " client_secret; echo
[ -z "$client_secret" ] || set_var GOOGLE_CLIENT_SECRET "$client_secret"
set_var AUTH_GOOGLE_ENABLED "true"

# Recreate only the auth container so it reads the new values; the database and the rest stay up.
remote "cd '$STACK_DIR' && docker compose up -d --no-deps auth"

echo "Names now set on the VM (values hidden):"
remote "awk -F= '/^(AUTH_GOOGLE_ENABLED|GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET)=/ { print \$1 (\$2==\"\" ? \"  EMPTY\" : \"  set\") }' '$ENV_FILE'"

# GoTrue's own /settings answers without a key and lists the providers it will offer.
for _ in 1 2 3 4 5 6; do
  settings="$(remote "docker exec hungry-prod-auth wget -qO- http://127.0.0.1:9999/settings" 2>/dev/null || true)"
  [ -n "$settings" ] && break
  sleep 3
done
if printf '%s' "$settings" | grep -Eq '"google" *: *true'; then
  echo "Google sign-in is ON in GoTrue."
else
  echo "GoTrue did not report Google as on. Check: docker logs hungry-prod-auth --tail 40" >&2
  exit 1
fi
