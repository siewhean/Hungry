#!/usr/bin/env bash
# Where does a slow search go: the database, a fresh connection, or the network?
# Run on your Mac from a Hungry checkout (read-only everywhere: nothing is written to prod):
#   bash ops/oci/hungry-prod/perf/time-catalog.sh 2>&1 | tee ~/hungry-catalog-timing.txt
# Then paste the output in the thread. Optional: VM=opc@<ip> VM_KEY=<path> to override.
#
# 1. Database time of every Search, stall page and dish page read (first call + warm p50/p95).
# 2. The same call on brand-new database connections (what a diner pays after a quiet spell).
# 3. Memory and connection settings of the prod containers.
# 4. The round trip from this Mac to api.usehungry.com (network + Cloudflare + database).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../../.." && pwd)"
VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
API="${API:-https://api.usehungry.com}"
DB=hungry-prod-db

vm() { ssh -i "$VM_KEY" -o BatchMode=yes -o ConnectTimeout=15 "$VM" "$@"; }
psql_vm() { vm "docker exec -i $DB psql -U postgres -d postgres -X $*"; }

echo "== 1. Database time per read (ms) =="
psql_vm "-f -" < "$HERE/catalog-timing.sql"

echo
echo "== 2. First call on a brand-new connection, then the same call again (ms) =="
for attempt in 1 2 3; do
  psql_vm "-At -f -" <<'SQL' | { grep -E "^Time" || true; } | sed "s/^/  connection $attempt: /"
\timing on
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e5a1","role":"authenticated"}', false) is not null;
set role authenticated;
select length(public.catalog_suggest('ch', 8)::text);
select length(public.catalog_suggest('ch', 8)::text);
select length(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)::text);
select length(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)::text);
SQL
done
echo "  (lines per connection: setup, set role, suggest 1st, suggest 2nd, results 1st, results 2nd)"

echo
echo "== 3. VM memory and the API's connection settings =="
vm "free -h; docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' | grep -E 'NAME|hungry-prod|matchday'; docker inspect hungry-prod-rest --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '^PGRST_DB_POOL' || echo 'PGRST_DB_POOL settings: defaults (idle connections closed after 30 s)'; nproc; uptime"

echo
echo "== 4. Round trip from this Mac to $API (seconds) =="
KEY="$(grep '^EXPO_PUBLIC_SUPABASE_ANON_KEY=' "$REPO/.env.production" | cut -d= -f2-)"
if [ -z "$KEY" ]; then
  echo "No EXPO_PUBLIC_SUPABASE_ANON_KEY in $REPO/.env.production" >&2
  exit 1
fi
curl -s "$API/cdn-cgi/trace" | grep -E '^(colo|loc)=' | sed 's/^/  cloudflare /' || true
call() {
  local label="$1" rpc="$2" body="$3"
  curl -s -o /dev/null -X POST "$API/rest/v1/rpc/$rpc" \
    -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
    --data "$body" \
    -w "  $label: http %{http_code}  connect %{time_connect}  tls %{time_appconnect}  first byte %{time_starttransfer}  total %{time_total}\n"
}
for run in 1 2 3; do
  call "suggest ch (run $run)" catalog_suggest '{"p_prefix":"ch","p_limit":8}'
done
for run in 1 2 3; do
  call "dishes chicken rice (run $run)" catalog_raw_dishes_page \
    '{"p_query":"chicken rice","p_lat":1.3404,"p_lng":103.709,"p_sort":"relevance","p_limit":24}'
done
echo "Done. Paste everything above in the thread."
