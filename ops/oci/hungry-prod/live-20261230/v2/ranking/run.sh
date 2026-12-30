#!/bin/bash
# Prints the SQL to send to the database. "trial" takes everything back at the end, "apply" keeps it,
# "undo" puts back what was there (needs old-defs.sql from 2-save-old.sql in this folder).
# Nothing is kept unless the last line arrives, so a cut connection or any error changes nothing.
set -eu
cd "$(dirname "$0")"
case "${1:-}" in trial) END=rollback;; apply|undo) END=commit;; *) echo "use: run.sh trial|apply|undo" >&2; exit 2;; esac
old() { [ "$(tail -n1 old-defs.sql 2>/dev/null)" = "-- end" ] || { echo "old-defs.sql is missing or cut short" >&2; exit 3; }; }
[ "$1" = trial ] || old
echo "\\set ON_ERROR_STOP 1"
echo "begin; set local lock_timeout='5s'; set local statement_timeout='60s';"
if [ "$1" = undo ]; then cat undo.sql; echo; cat old-defs.sql; echo; echo "commit;"; exit; fi
cat 3-change.sql
echo
echo "select count(*) as rankings_carried_over from public.food_rankings;"
echo "$END;"
