#!/usr/bin/env bash
# Keeps the catalog search data in the database's memory. Runs ON the OCI VM from cron every
# minute (README "Keep search data warm"); it warms once when a new catalog release has gone
# live since the last warm-up (a new release starts cold), and otherwise does nothing. Warming
# every 5 minutes kept the 2-core VM busy about half the time (Dec 20 check), so it is off by default.
# Read-only: warm-catalog.sql rolls back.
#   DB_CONTAINER   default hungry-prod-db
#   WARM_LOG       default /opt/hungry-prod/logs/warm-catalog.log (kept under ~1 MB)
#   WARM_STATE     default /opt/hungry-prod/logs/warm-catalog.state (last release and time warmed)
#   WARM_EVERY     default 0 = never (seconds between warm-ups while the release stays the same)
#   WARM_FORCE=1   warm now whatever the state says
# Exits non-zero when the warm-up fails, so cron mail or a monitor can flag it.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB_CONTAINER="${DB_CONTAINER:-hungry-prod-db}"
WARM_LOG="${WARM_LOG:-/opt/hungry-prod/logs/warm-catalog.log}"
WARM_STATE="${WARM_STATE:-/opt/hungry-prod/logs/warm-catalog.state}"
WARM_EVERY="${WARM_EVERY:-0}"
MAX_LOG_BYTES=1048576

mkdir -p "$(dirname "$WARM_LOG")" "$(dirname "$WARM_STATE")"
if [ -f "$WARM_LOG" ] && [ "$(wc -c <"$WARM_LOG" | tr -d ' ')" -gt "$MAX_LOG_BYTES" ]; then
  tail -n 2000 "$WARM_LOG" >"$WARM_LOG.tmp" && mv "$WARM_LOG.tmp" "$WARM_LOG"
fi

# Only one warm-up at a time (a slow one must not pile up behind the next minute's cron run).
exec 9>"$WARM_STATE.lock"
if ! flock -n 9; then exit 0; fi

NOW="$(date -u +%s)"
STAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
RELEASE="$(docker exec "$DB_CONTAINER" psql -U postgres -d postgres -XAtc \
  "select coalesce((select id::text from public.catalog_releases where status = 'active' order by created_at desc limit 1), '')" 2>/dev/null || true)"
BUILDING="$(docker exec "$DB_CONTAINER" psql -U postgres -d postgres -XAtc \
  "select count(*) from public.catalog_releases where status = 'building'" 2>/dev/null || echo 0)"
LAST_RELEASE=""
LAST_AT=0
if [ -f "$WARM_STATE" ]; then
  read -r LAST_RELEASE LAST_AT <"$WARM_STATE" || true
fi
LAST_AT="${LAST_AT:-0}"

REASON=""
if [ "${WARM_FORCE:-0}" = 1 ]; then
  REASON="asked"
elif [ "$BUILDING" != 0 ]; then
  exit 0  # a publish is running: warm the new release once it is live
elif [ -n "$RELEASE" ] && [ "$RELEASE" != "$LAST_RELEASE" ]; then
  REASON="new release ${RELEASE:0:8}"
elif [ "$WARM_EVERY" -gt 0 ] && [ $((NOW - LAST_AT)) -ge "$WARM_EVERY" ]; then
  REASON="every ${WARM_EVERY}s"
else
  exit 0
fi

if OUT="$(docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -X -q -f - <"$HERE/warm-catalog.sql" 2>&1)"; then
  echo "$STAMP ok ($REASON) $(printf '%s\n' "$OUT" | grep -o 'warm-catalog: .*' | tail -n 1)" >>"$WARM_LOG"
  printf '%s %s\n' "$RELEASE" "$NOW" >"$WARM_STATE"
else
  echo "$STAMP FAILED ($REASON) $(printf '%s' "$OUT" | tr '\n' ' ' | cut -c1-400)" >>"$WARM_LOG"
  printf '%s\n' "$OUT" >&2
  exit 1
fi
