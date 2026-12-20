#!/usr/bin/env bash
# Hungry: where the time of one app request goes (research for "is this the fastest it can be").
# Read only everywhere: it changes nothing on the server, the database or Cloudflare.
# Run on your Mac:
#   curl -fsSL https://raw.githubusercontent.com/siewhean/hungry/<commit>/ops/oci/hungry-prod/perf/where-time-goes.sh -o /tmp/wtg.sh && bash /tmp/wtg.sh
# It saves everything to ~/hungry-where-time-goes-<date>.txt.
#
# For eight reads the app makes it times the same request three ways:
#   1. database only        the function itself, inside the database on the VM
#   2. on the VM            a full API request (Kong, PostgREST, the rate check, the database),
#                           sent from the VM to itself, so no network distance at all
#   3. from this Mac        the same request the way a phone in Singapore sends it, through
#                           Cloudflare's Singapore edge and the tunnel to the VM, with the
#                           Singapore edge cache missed on purpose, and then hit
# Then: where the VM is (Oracle's own record) and how long the network alone takes.
set -uo pipefail

VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
API="https://api.usehungry.com"
LOCAL="http://127.0.0.1:54322"
# The public anon key every app build ships with (eas.json); it only reads what a guest may read.
KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzk2NTM0MTA4LCJleHAiOjIxMTE4OTQxMDh9.F-Rs0jw305Lb66Bpq6iAieDAn4o8_Lz696goK_QKxpU"
OUT="$HOME/hungry-where-time-goes-$(date +%Y%m%d-%H%M).txt"

vm() { ssh -i "$VM_KEY" -o BatchMode=yes -o ConnectTimeout=15 "$VM" "$@"; }
psqlvm() { vm "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -At -F '|'"; }

{
echo "Hungry: where the time goes  $(date)"
echo

echo "################ A. Where the VM is ################"
vm "curl -s -m 5 -H 'Authorization: Bearer Oracle' http://169.254.169.254/opc/v2/instance/ | grep -E '\"(region|canonicalRegionName|availabilityDomain|shape)\"'" || echo "  (Oracle's record could not be read)"
echo
echo "== Cloudflare edge that this Mac uses, and the one the VM's tunnel uses =="
curl -s "$API/cdn-cgi/trace" | grep -E '^(colo|loc)=' | sed 's/^/  this Mac: /'
vm "curl -s -m 10 https://api.usehungry.com/cdn-cgi/trace | grep -E '^(colo|loc)='" | sed 's/^/  the VM:   /'
echo

echo "################ B. Network alone (no server work) ################"
echo "== This Mac to Cloudflare's edge: the edge answers this itself, the VM is not asked (seconds) =="
for i in 1 2 3 4 5; do
  curl -s -o /dev/null "$API/cdn-cgi/trace" -w "  try $i: connect %{time_connect}  secure %{time_appconnect}  answer %{time_starttransfer}\n"
done
echo "== The VM to its nearest Cloudflare edge (seconds) =="
vm 'for i in 1 2 3; do curl -s -o /dev/null https://api.usehungry.com/cdn-cgi/trace -w "  try $i: connect %{time_connect}  secure %{time_appconnect}  answer %{time_starttransfer}\n"; done'
echo

# A popular stall and one of its dishes in the active catalog, for the stall and dish page reads.
IDS=$(printf '%s\n' "select c.venue_id, (select d.id from public.catalog_raw_dish_cards d where d.release_id = c.release_id and d.venue_id = c.venue_id order by d.review_count desc, d.id limit 1) from public.catalog_raw_dish_cards c where c.release_id = (select id from public.catalog_releases where status = 'active') group by c.release_id, c.venue_id order by count(*) desc, c.venue_id limit 1;" | psqlvm)
VENUE="${IDS%%|*}"; DISH="${IDS##*|}"
echo "Stall used for the stall and dish page reads: $VENUE, dish $DISH"
echo

# name | RPC | JSON body | is it in the Singapore edge cache (yes/no)
CASES=(
  "launch zone places|get_launch_zone_places|{}|no"
  "first letter 'c'|catalog_first_letter_search|{\"p_prefix\":\"c\",\"p_lat\":1.3404,\"p_lng\":103.709}|no"
  "suggest 'chick'|catalog_suggest|{\"p_prefix\":\"chick\",\"p_limit\":LIMIT8}|yes"
  "dishes 'chicken rice'|catalog_raw_dishes_page|{\"p_query\":\"chicken rice\",\"p_lat\":1.3404,\"p_lng\":103.709,\"p_sort\":\"relevance\",\"p_limit\":LIMIT24}|yes"
  "stalls 'chicken rice'|catalog_raw_venues_page|{\"p_query\":\"chicken rice\",\"p_lat\":1.3404,\"p_lng\":103.709,\"p_sort\":\"relevance\",\"p_limit\":LIMIT24}|yes"
  "stall menu, 24 dishes|catalog_raw_dishes_page|{\"p_venue_id\":\"$VENUE\",\"p_sort\":\"quality\",\"p_limit\":LIMIT24}|yes"
  "stall header|get_stall_header|{\"p_venue_id\":\"$VENUE\"}|no"
  "dish detail|get_dish_detail|{\"p_dish_id\":\"$DISH\"}|no"
)
# The edge cache keys on the exact body, so a limit one lower than any earlier run misses it on purpose.
SALT=$(( $(date +%s) % 7 ))
body_for() { local b="$1" n="$2"; b="${b//LIMIT8/$((7 - n % 3))}"; b="${b//LIMIT24/$((23 - SALT - 7 * (n % 2)))}"; printf '%s' "$b"; }

echo "################ C. One request, three ways (milliseconds) ################"
for c in "${CASES[@]}"; do
  IFS='|' read -r name rpc body edge <<<"$c"
  echo "== $name ($rpc) =="
  # 1. Database only: the same call as a guest, timed inside the database, warm (best of 3).
  b0=$(body_for "$body" 0)
  ms=$(printf '%s\n' "begin; select set_config('request.jwt.claims', '{\"role\":\"anon\"}', true); set local role anon;
do \$\$ declare t0 timestamptz; best numeric := null; r text; begin
  for i in 1..4 loop
    t0 := clock_timestamp();
    execute format('select (row(x.*))::text from public.%I(%s) x', '$rpc',
      (select string_agg(format('%s => %L', k, case when jsonb_typeof(v) = 'string' then v #>> '{}' else v::text end), ', ')
       from jsonb_each('$b0'::jsonb) e(k, v))) into r;
    if i > 1 then best := least(coalesce(best, 1e9), extract(epoch from clock_timestamp() - t0) * 1000); end if;
  end loop;
  raise notice 'db_ms=%', round(best, 1);
end \$\$; rollback;" | vm "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -q" 2>&1 | sed -n 's/.*db_ms=\([0-9.]*\).*/\1/p')
  echo "  1. database only, warm, best of 3:  ${ms:-?} ms"
  # 2. Full API request on the VM itself (no distance).
  vm "for i in 1 2 3; do curl -s -o /dev/null -X POST '$LOCAL/rest/v1/rpc/$rpc' -H 'apikey: $KEY' -H 'Authorization: Bearer $KEY' -H 'Content-Type: application/json' --data '$b0' -w '  2. on the VM, try \$i:  http %{http_code}  answer %{time_starttransfer} s  bytes %{size_download}\n'; done"
  # 3. From this Mac through Cloudflare: new search text each time (edge cache missed), then the same again.
  for i in 1 2 3; do
    bi=$(body_for "$body" "$i")
    curl -s -o /dev/null -D /tmp/wtg-h -X POST "$API/rest/v1/rpc/$rpc" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
      -H "Content-Type: application/json" --data "$bi" --max-time 30 \
      -w "  3. from this Mac, try $i:  http %{http_code}  connect %{time_connect}  answer %{time_starttransfer} s  bytes %{size_download}"
    echo "  edge cache $(grep -i '^x-hungry-edge-cache' /tmp/wtg-h | tr -d '\r' | cut -d' ' -f2)"
  done
  if [ "$edge" = yes ]; then
    bi=$(body_for "$body" 3)
    curl -s -o /dev/null -D /tmp/wtg-h -X POST "$API/rest/v1/rpc/$rpc" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
      -H "Content-Type: application/json" --data "$bi" --max-time 30 \
      -w "  3. from this Mac, same search again:  http %{http_code}  connect %{time_connect}  answer %{time_starttransfer} s"
    echo "  edge cache $(grep -i '^x-hungry-edge-cache' /tmp/wtg-h | tr -d '\r' | cut -d' ' -f2)"
  fi
  echo
done

echo "################ D. Is anything heavy running right now (it would slow every number above) ################"
printf '%s\n' "select pid, now() - query_start, left(regexp_replace(query, '\s+', ' ', 'g'), 100) from pg_stat_activity where state = 'active' and pid <> pg_backend_pid() and now() - query_start > interval '5 seconds';
select status, count(*) from public.catalog_releases group by status;" | psqlvm
vm "uptime"
} 2>&1 | tee "$OUT"

echo
echo "Saved to $OUT"
