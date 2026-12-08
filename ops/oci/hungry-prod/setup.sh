#!/usr/bin/env bash
# Prepare /opt/hungry-prod on the OCI VM. Safe to re-run: it never overwrites an existing .env.
# It starts nothing and touches no other container. Run as the user that runs docker.
#   ./setup.sh            create .env (generated secrets), kong.yml, volumes
#   ./setup.sh --check    only check the files and print the memory budget
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

die() { echo "ERROR: $*" >&2; exit 1; }
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# HS256 JWT for a Supabase role, valid 10 years: jwt <secret> <role>
jwt() {
  local header payload sig exp
  exp=$(( $(date +%s) + 315360000 ))
  header=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  payload=$(printf '{"role":"%s","iss":"supabase","iat":%s,"exp":%s}' "$2" "$(date +%s)" "$exp" | b64url)
  sig=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -hmac "$1" -binary | b64url)
  printf '%s.%s.%s' "$header" "$payload" "$sig"
}

set_var() { # set_var NAME VALUE: replace "NAME=" line in .env
  local name="$1" value="$2"
  sed -i.bak "s|^${name}=.*|${name}=${value}|" .env && rm -f .env.bak
}

command -v openssl >/dev/null || die "openssl not found"
command -v envsubst >/dev/null || die "envsubst not found (apt install gettext-base)"

if [ "${1:-}" = "--check" ]; then
  [ -f .env ] || die ".env is missing"
  [ -f .env.functions ] || die ".env.functions is missing"
  [ "$(stat -c %a .env)" = "600" ] || die ".env must be chmod 600"
  [ "$(stat -c %a .env.functions)" = "600" ] || die ".env.functions must be chmod 600"
  echo "Memory limits (sum of defaults): db 2g + auth 256m + rest 384m + storage 384m + functions 768m + kong 256m + cloudflared 128m = about 4.2 GB"
  echo "Free memory now:"; free -h | head -2
  echo "Stop hungry-staging first if 'available' is under 5 GB:  docker compose -f /opt/hungry-staging/docker-compose.yml stop"
  exit 0
fi

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  set_var POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  set_var JWT_SECRET "$(openssl rand -hex 32)"
  set -a; . ./.env; set +a
  set_var ANON_KEY "$(jwt "$JWT_SECRET" anon)"
  set_var SERVICE_ROLE_KEY "$(jwt "$JWT_SECRET" service_role)"
  set_var SEND_EMAIL_HOOK_SECRET "v1,whsec_$(openssl rand -base64 32)"
  echo "Created .env with new secrets. Fill CLOUDFLARE_TUNNEL_TOKEN and the Google values yourself."
else
  echo ".env already exists, left as it is."
fi
if [ ! -f .env.functions ]; then
  cp .env.functions.example .env.functions
  chmod 600 .env.functions
  echo "Created .env.functions. Fill the secrets (never paste them in chat)."
fi

set -a; . ./.env; set +a
[ -n "${ANON_KEY:-}" ] && [ -n "${SERVICE_ROLE_KEY:-}" ] || die "ANON_KEY / SERVICE_ROLE_KEY are empty in .env"
envsubst '${ANON_KEY} ${SERVICE_ROLE_KEY}' < kong.yml.template > kong.yml
chmod 600 kong.yml

mkdir -p volumes/db/data volumes/storage volumes/functions/main
echo "Next: copy the function folders into volumes/functions (see README, step 4), then"
echo "  docker compose config -q && docker compose up -d db"
echo "The anon key (public, goes into the app build) is:"
grep '^ANON_KEY=' .env | cut -d= -f2-
