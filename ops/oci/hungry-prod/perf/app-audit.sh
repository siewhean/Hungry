#!/usr/bin/env bash
# Hungry speed audit: how long every main screen's data takes, from the database to the phone.
# Read only everywhere. Run on your Mac (no Hungry checkout needed):
#   curl -fsSL https://raw.githubusercontent.com/siewhean/hungry/claude/speed-audit/ops/oci/hungry-prod/perf/app-audit.sh -o /tmp/app-audit.sh && bash /tmp/app-audit.sh
# It saves everything to ~/hungry-speed-audit-<date>.txt and prints the short summary at the end.
# Optional: VM=opc@<ip> VM_KEY=<path> BRANCH=<branch> PART=snapshot|screens|edge (default: all).
set -uo pipefail

VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
BRANCH="${BRANCH:-claude/speed-audit}"
PART="${PART:-all}"
RAW="https://raw.githubusercontent.com/siewhean/hungry/$BRANCH/ops/oci/hungry-prod/perf"
API="https://api.usehungry.com"
# The public anon key every app build ships with (eas.json); it only reads what a guest may read.
KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzk2NTM0MTA4LCJleHAiOjIxMTE4OTQxMDh9.F-Rs0jw305Lb66Bpq6iAieDAn4o8_Lz696goK_QKxpU"
OUT="$HOME/hungry-speed-audit-$(date +%Y%m%d-%H%M).txt"
TMP="$(mktemp -d)"

vm() { ssh -i "$VM_KEY" -o BatchMode=yes -o ConnectTimeout=15 "$VM" "$@"; }
sql() { vm "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -f -" < "$1"; }

{
echo "Hungry speed audit $(date)  branch $BRANCH"
echo

if [ "$PART" = all ] || [ "$PART" = snapshot ]; then
  echo "################ 1. Live traffic, settings and table health ################"
  curl -fsSL "$RAW/app-audit-snapshot.sql" -o "$TMP/snapshot.sql" && sql "$TMP/snapshot.sql"
  echo
  echo "== VM memory, disk and load =="
  vm "free -h; df -h / | tail -1; uptime; nproc; docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' | grep -E 'NAME|hungry-prod'"
  echo
  echo "== Publish or other heavy work running now (wait for it to finish before trusting timings) =="
  vm "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -At -c \"select pid, now() - query_start as running_for, left(regexp_replace(query, '\s+', ' ', 'g'), 120) from pg_stat_activity where state = 'active' and pid <> pg_backend_pid() and now() - query_start > interval '5 seconds'\""
  echo
fi

if [ "$PART" = all ] || [ "$PART" = screens ]; then
  echo "################ 2. Database time behind each screen ################"
  curl -fsSL "$RAW/app-audit-screens.sql" -o "$TMP/screens.sql" && sql "$TMP/screens.sql"
  echo
fi

if [ "$PART" = all ] || [ "$PART" = edge ]; then
  echo "################ 3. Round trip from this Mac to $API (seconds) ################"
  curl -s "$API/cdn-cgi/trace" | grep -E '^(colo|loc)=' | sed 's/^/  cloudflare /'
  call() {
    curl -s -o /dev/null -X POST "$API/rest/v1/rpc/$2" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
      -H "Content-Type: application/json" --data "$3" --max-time 30 \
      -w "  $1: http %{http_code}  first byte %{time_starttransfer}  total %{time_total}  bytes %{size_download}\n"
  }
  for run in 1 2 3; do
    echo " run $run"
    call "launch zone places   " get_launch_zone_places '{}'
    call "suggest 'chick'      " catalog_suggest '{"p_prefix":"chick","p_limit":8}'
    call "search chicken rice  " catalog_raw_dishes_page '{"p_query":"chicken rice","p_lat":1.3404,"p_lng":103.709,"p_sort":"relevance","p_limit":24}'
    call "stalls chicken rice  " catalog_raw_venues_page '{"p_query":"chicken rice","p_lat":1.3404,"p_lng":103.709,"p_sort":"relevance","p_limit":24}'
  done
  echo
  echo "== One dish photo (size and time) =="
  photo="$(curl -s -X POST "$API/rest/v1/rpc/catalog_raw_dishes_page" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" --data '{"p_query":"chicken rice","p_limit":24}' | grep -o '"image_url" *: *"[^"]*"' | head -1 | sed 's/.*: *"//; s/"$//')"
  if [ -n "$photo" ]; then
    echo "  url host: $(echo "$photo" | awk -F/ '{print $3}')"
    curl -s -o /dev/null "$photo" -w "  photo: http %{http_code}  total %{time_total}s  bytes %{size_download}\n" --max-time 30
  else
    echo "  no photo found in the first results"
  fi
fi
} 2>&1 | tee "$OUT"

rm -rf "$TMP"
echo
echo "Saved to $OUT"
