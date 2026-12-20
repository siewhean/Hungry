#!/usr/bin/env bash
# Hungry: why the search page is slow to show dishes and stalls. Read only everywhere.
# Run on the Mac:
#   curl -fsSL https://raw.githubusercontent.com/siewhean/hungry/<commit>/ops/oci/hungry-prod/perf/search-page-check.sh -o /tmp/spc.sh && BRANCH=<commit> bash /tmp/spc.sh
# 1. In the database: the plan of each slow step inside dish and stall search ("chicken rice").
# 2. On this Mac: how big each photo on the first page is and how long it takes to download,
#    the way the phone fetches it (the photos come from the brands' own websites).
# Saves ~/hungry-search-page-<date>.txt.
set -uo pipefail
VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
BRANCH="${BRANCH:-claude/speed-audit}"
RAW="https://raw.githubusercontent.com/siewhean/hungry/$BRANCH/ops/oci/hungry-prod/perf"
OUT="$HOME/hungry-search-page-$(date +%Y%m%d-%H%M).txt"
TMP="$(mktemp -d)"
curl -fsSL "$RAW/search-page.sql" -o "$TMP/sp.sql" || { echo "download failed"; exit 1; }
{
  echo "Hungry search page check $(date)  $BRANCH"
  ssh -i "$VM_KEY" -o BatchMode=yes -o ConnectTimeout=15 "$VM" "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -f -" < "$TMP/sp.sql" 2>&1 | tee "$TMP/db.txt"
  echo
  echo "######## 6. Photos on the first page, fetched from this Mac (bytes, seconds, host)"
  total=0; n=0
  while read -r _ kind url; do
    [ -z "${url:-}" ] && continue
    line=$(curl -s -o /dev/null -L -m 20 -w "%{http_code} %{size_download} %{time_total}" "$url")
    host=$(printf '%s' "$url" | sed -E 's#^https?://([^/]+).*#\1#')
    echo "  $kind  $line  $host"
    total=$((total + $(echo "$line" | cut -d' ' -f2))); n=$((n + 1))
  done < <(grep '^PHOTO ' "$TMP/db.txt")
  echo "  $n photos, $((total / 1024)) KB in all"
} > "$OUT"
rm -rf "$TMP"
echo "Saved to $OUT. Please send me that file."
