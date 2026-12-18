#!/usr/bin/env bash
# Run on the Mac. Installs the publish-aware catalog warm-up on the VM: copies warm-catalog.sh and
# warm-catalog.sql to /opt/hungry-prod/perf, makes the crontab line run every minute (the script
# itself warms at once after a publish and otherwise every 5 minutes), runs one warm-up now and
# shows the last log lines. Read-only for the database (the warm-up SQL rolls back).
# Optional: VM=opc@<ip> VM_KEY=<path> BRANCH=<commit or branch>
set -euo pipefail
VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
BRANCH="${BRANCH:-claude/speed-audit}"
RAW="https://raw.githubusercontent.com/siewhean/hungry/$BRANCH/ops/oci/hungry-prod/perf"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL "$RAW/warm-catalog.sh" -o "$TMP/warm-catalog.sh"
curl -fsSL "$RAW/warm-catalog.sql" -o "$TMP/warm-catalog.sql"
bash -n "$TMP/warm-catalog.sh"
scp -q -i "$VM_KEY" "$TMP/warm-catalog.sh" "$TMP/warm-catalog.sql" "$VM:/tmp/"
ssh -i "$VM_KEY" -o BatchMode=yes "$VM" '
  set -e
  mkdir -p /opt/hungry-prod/perf /opt/hungry-prod/logs
  for f in warm-catalog.sh warm-catalog.sql; do
    [ -f /opt/hungry-prod/perf/$f ] && cp /opt/hungry-prod/perf/$f /opt/hungry-prod/perf/$f.before-20261218 || true
    install -m 0755 /tmp/$f /opt/hungry-prod/perf/$f
  done
  line="* * * * * /opt/hungry-prod/perf/warm-catalog.sh >/dev/null 2>&1"
  { crontab -l 2>/dev/null | grep -v "/opt/hungry-prod/perf/warm-catalog.sh" || true; echo "$line"; } | crontab -
  echo "== crontab line for the warm-up"
  crontab -l | grep warm-catalog
  echo "== one warm-up now"
  WARM_FORCE=1 /opt/hungry-prod/perf/warm-catalog.sh
  tail -n 3 /opt/hungry-prod/logs/warm-catalog.log
  echo "WARM-UP INSTALLED"
'
