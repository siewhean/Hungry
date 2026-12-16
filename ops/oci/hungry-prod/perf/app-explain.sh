#!/usr/bin/env bash
# Prints the plans inside the slow reads (read only). Saves ~/hungry-explain-<date>.txt.
set -uo pipefail
VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
BRANCH="${BRANCH:-claude/speed-audit}"
RAW="https://raw.githubusercontent.com/siewhean/hungry/$BRANCH/ops/oci/hungry-prod/perf"
OUT="$HOME/hungry-${FILE:-app-explain}-$(date +%Y%m%d-%H%M).txt"
TMP="$(mktemp -d)"
FILE="${FILE:-app-explain}"
curl -fsSL "$RAW/$FILE.sql" -o "$TMP/explain.sql" || { echo "download failed"; exit 1; }
ssh -i "$VM_KEY" -o BatchMode=yes -o ConnectTimeout=15 "$VM" "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -f -" < "$TMP/explain.sql" > "$OUT" 2>&1
echo "Saved to $OUT ($(wc -l < "$OUT") lines). Please send me that file."
