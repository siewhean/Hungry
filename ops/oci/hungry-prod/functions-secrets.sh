#!/usr/bin/env bash
# Fill /opt/hungry-prod/.env.functions on the VM from the Mac. Secret values are typed here with no echo and go
# to the VM over ssh stdin: they are never printed, logged or put on a command line.
#   VM=opc@129.146.6.204 VM_KEY="$HOME/.ssh/<key>" ops/oci/hungry-prod/functions-secrets.sh
# Press Enter on a prompt to leave that value as it is. Safe to run again.
set -euo pipefail
FILE="${ENV_FILE:-/opt/hungry-prod/.env.functions}"

remote() {
  if [ -n "${REMOTE_TEST:-}" ]; then bash -c "$1"; else
    : "${VM:?set VM, e.g. opc@129.146.6.204}" "${VM_KEY:?set VM_KEY to the ssh key file}"
    ssh -i "$VM_KEY" -o IdentitiesOnly=yes "$VM" "$1"
  fi
}

# set_var NAME VALUE: replace or add NAME=VALUE (value read from stdin on the far side, any characters).
set_var() {
  printf '%s' "$2" | remote "k='$1'; v=\$(cat); f='$FILE'; umask 077; touch \"\$f\"; { grep -v \"^\$k=\" \"\$f\" || true; printf '%s=%s\n' \"\$k\" \"\$v\"; } > \"\$f.tmp\" && mv \"\$f.tmp\" \"\$f\" && chmod 600 \"\$f\""
}

# Not secret: same values as hosted prod (sender and Resend template ids from the Resend account).
set_var RESEND_FROM "Hungry <no-reply@mail.usehungry.com>"
set_var RESEND_TEMPLATE_SIGNIN_ID "b80e4e0d-2144-4716-a219-311e21266065"
set_var RESEND_TEMPLATE_SIGNUP_ID "b226e5d3-d893-4688-8ffa-9e6e7aa7c598"
set_var RESEND_TEMPLATE_RECOVERY_ID "3c39a777-357a-4ff1-b6d6-34e7f6cb442f"
set_var RESEND_TEMPLATE_MAGICLINK_ID "ba8062a9-9b53-4d34-ae38-d634a83b2061"
set_var AI_PROVIDER "anthropic"
set_var MERCHANT_ALERTS_ENABLED "false"
for n in CHECK_PHOTO_SAFETY INGEST_MENU_PHOTO OPS_DISHES_DRAFT GUEST_SESSION; do
  set_var "${n}_ALLOWED_ORIGINS" "https://usehungry.com,http://localhost:3000"
done

# Random worker tokens that nothing outside the VM needs to know (hosted prod never set the notification and
# orphan-media Vault entries, and the app does not call guest-sessions).
for n in NOTIFICATION_WORKER_TOKEN ORPHAN_MEDIA_WORKER_TOKEN TASTE_TAGGING_WORKER_TOKEN GUEST_SESSION_API_KEY; do
  set_var "$n" "$(openssl rand -hex 32)"
done

# Typed by sh (no echo). Enter = keep what is there.
ask_secret() {
  local v; read -rs -p "$1: " v; echo
  [ -z "$v" ] || set_var "$1" "$v"
}
ask_plain() {
  local v; read -r -p "$1 [Enter to skip]: " v
  [ -z "$v" ] || set_var "$1" "$v"
}
for n in RESEND_API_KEY ANTHROPIC_API_KEY GOOGLE_CLOUD_VISION_API_KEY SENTRY_DSN EXPO_ACCESS_TOKEN GEMINI_API_KEY; do
  ask_secret "$n"
done
ask_plain REPORT_DIGEST_TO
echo "Done. Names set on the VM (values hidden):"
remote "cut -d= -f1 '$FILE' | tr '\n' ' '; echo; awk -F= '\$2==\"\" {print \"EMPTY: \" \$1}' '$FILE'"
