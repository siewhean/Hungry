#!/usr/bin/env bash
# Keeps the catalog search data in the database's memory. Runs ON the OCI VM from cron, every
# 5 minutes (README "Keep search data warm"). Read-only: warm-catalog.sql rolls back.
#   DB_CONTAINER   default hungry-prod-db
#   WARM_LOG       default /opt/hungry-prod/logs/warm-catalog.log (kept under ~1 MB)
# Exits non-zero when the warm-up fails, so cron mail or a monitor can flag it.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB_CONTAINER="${DB_CONTAINER:-hungry-prod-db}"
WARM_LOG="${WARM_LOG:-/opt/hungry-prod/logs/warm-catalog.log}"
MAX_LOG_BYTES=1048576

mkdir -p "$(dirname "$WARM_LOG")"
if [ -f "$WARM_LOG" ] && [ "$(wc -c <"$WARM_LOG" | tr -d ' ')" -gt "$MAX_LOG_BYTES" ]; then
  tail -n 2000 "$WARM_LOG" >"$WARM_LOG.tmp" && mv "$WARM_LOG.tmp" "$WARM_LOG"
fi

STAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if OUT="$(docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -X -q -f - <"$HERE/warm-catalog.sql" 2>&1)"; then
  echo "$STAMP ok $(printf '%s\n' "$OUT" | grep -o 'warm-catalog: .*' | tail -n 1)" >>"$WARM_LOG"
else
  echo "$STAMP FAILED $(printf '%s' "$OUT" | tr '\n' ' ' | cut -c1-400)" >>"$WARM_LOG"
  printf '%s\n' "$OUT" >&2
  exit 1
fi
