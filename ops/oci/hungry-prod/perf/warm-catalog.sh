#!/usr/bin/env bash
# Keeps the catalog search data in the database's memory. Runs ON the OCI VM from cron every
# minute (README "Keep search data warm"). It warms when a new catalog release has gone live since
# the last warm-up (a new release starts cold), and otherwise once every WARM_EVERY seconds.
# A run skips, never queues: when another warm-up is running, and while a publish or a clean-up is
# running (warm-catalog.sql also checks that before every read and stops itself).
# Read-only: warm-catalog.sql rolls back.
#   DB_CONTAINER   default hungry-prod-db
#   WARM_LOG       default /opt/hungry-prod/logs/warm-catalog.log (kept under ~1 MB)
#   WARM_STATE     default /opt/hungry-prod/logs/warm-catalog.state (last release and time warmed)
#   WARM_EVERY     default 600 (seconds between warm-ups while the release stays the same; 0 = never)
#   WARM_FORCE=1   warm now whatever the state says (still skips for a publish or another warm-up)
# Exits non-zero when the warm-up fails, so cron mail or a monitor can flag it.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB_CONTAINER="${DB_CONTAINER:-hungry-prod-db}"
WARM_LOG="${WARM_LOG:-/opt/hungry-prod/logs/warm-catalog.log}"
WARM_STATE="${WARM_STATE:-/opt/hungry-prod/logs/warm-catalog.state}"
WARM_EVERY="${WARM_EVERY:-600}"
RETRY_AFTER_FAILURE=300 # seconds; a struggling server must not get a new attempt every minute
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
FAILED_AT=0
if [ -f "$WARM_STATE.failed" ]; then read -r FAILED_AT <"$WARM_STATE.failed" || true; fi
if [ "${WARM_FORCE:-0}" != 1 ] && [ $((NOW - ${FAILED_AT:-0})) -lt "$RETRY_AFTER_FAILURE" ]; then exit 0; fi

RELEASE="$(timeout 20 docker exec "$DB_CONTAINER" psql -U postgres -d postgres -XAtc \
  "select id from public.catalog_releases where status = 'active' order by created_at desc limit 1" 2>/dev/null || true)"
if [ -z "$RELEASE" ]; then exit 0; fi # database unreachable, or nothing published to warm
LAST_RELEASE=""
LAST_AT=0
if [ -f "$WARM_STATE" ]; then
  read -r LAST_RELEASE LAST_AT <"$WARM_STATE" || true
fi
LAST_AT="${LAST_AT:-0}"

REASON=""
if [ "${WARM_FORCE:-0}" = 1 ]; then
  REASON="asked"
elif [ "$RELEASE" != "$LAST_RELEASE" ]; then
  REASON="new release ${RELEASE:0:8}"
elif [ "$WARM_EVERY" -gt 0 ] && [ $((NOW - LAST_AT)) -ge "$WARM_EVERY" ]; then
  REASON="every ${WARM_EVERY}s"
else
  exit 0
fi

# The server ends the warm-up at 60 s; the 75 s here only covers a stuck docker client.
if OUT="$(timeout 75 docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -X -q -f - <"$HERE/warm-catalog.sql" 2>&1)"; then
  RESULT="$(printf '%s\n' "$OUT" | grep -o 'warm-catalog: .*' | tail -n 1 || true)"
  rm -f "$WARM_STATE.failed"
  case "$RESULT" in
    *skipped:* | *"publish or clean-up"*)
      # Not warm yet: leave the state alone, so the next minute tries again.
      echo "$STAMP skip ($REASON) $RESULT" >>"$WARM_LOG"
      ;;
    *)
      echo "$STAMP ok ($REASON) $RESULT" >>"$WARM_LOG"
      printf '%s %s\n' "$RELEASE" "$NOW" >"$WARM_STATE"
      ;;
  esac
else
  echo "$STAMP FAILED ($REASON) $(printf '%s' "$OUT" | tr '\n' ' ' | cut -c1-400)" >>"$WARM_LOG"
  printf '%s\n' "$NOW" >"$WARM_STATE.failed"
  printf '%s\n' "$OUT" >&2
  exit 1
fi
