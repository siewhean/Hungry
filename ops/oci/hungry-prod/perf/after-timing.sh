#!/usr/bin/env bash
# Run on the Mac. Waits until no catalog publish or catalog clean-up is running on the live database
# (checks every 30 seconds, gives up after 60 minutes), then runs the frozen speed checker
# (app-audit.sh at AUDIT_BRANCH) and the search page check. Read only. Both save a file in ~.
# Optional: VM=opc@<ip> VM_KEY=<path> BRANCH=<commit for the search page check>
set -euo pipefail
VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
AUDIT_BRANCH="8db2d2fb7723b47d927f7dda521749953be85cf3"
BRANCH="${BRANCH:-claude/speed-audit}"
busy() {
  ssh -i "$VM_KEY" -o BatchMode=yes -o ConnectTimeout=15 "$VM" \
    "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -At -c \"select count(*) from pg_stat_activity where state = 'active' and pid <> pg_backend_pid() and (query ilike '%catalog_raw_publish_release%' or query ilike '%catalog_prune_old_releases%' or query ilike '%vacuum%catalog_raw_%' or query ilike 'autovacuum:%catalog_raw_%')\"" 2>/dev/null | tr -dc '0-9'
}
for i in $(seq 1 120); do
  n="$(busy)"
  if [ "${n:-1}" = 0 ]; then break; fi
  [ "$i" = 120 ] && { echo "A publish or clean-up is still running after 60 minutes; try again later."; exit 1; }
  echo "$(date +%H:%M:%S) a publish or clean-up is running; waiting 30 seconds"
  sleep 30
done
echo "$(date +%H:%M:%S) nothing heavy is running; starting the timing"
curl -fsSL "https://raw.githubusercontent.com/siewhean/hungry/$AUDIT_BRANCH/ops/oci/hungry-prod/perf/app-audit.sh" -o /tmp/app-audit.sh
BRANCH="$AUDIT_BRANCH" bash /tmp/app-audit.sh
curl -fsSL "https://raw.githubusercontent.com/siewhean/hungry/$BRANCH/ops/oci/hungry-prod/perf/search-page-check.sh" -o /tmp/spc.sh
BRANCH="$BRANCH" bash /tmp/spc.sh
echo "AFTER TIMING DONE"
