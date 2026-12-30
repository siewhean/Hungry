#!/bin/bash
# Prints the SQL to send to the database. "trial" takes everything back at the end, "apply" keeps it.
# Nothing is kept unless the last line arrives, so a cut connection or any error changes nothing.
set -eu
cd "$(dirname "$0")"
case "${1:-}" in trial|apply) ;; *) echo "use: run.sh trial|apply" >&2; exit 2;; esac
echo "\\set ON_ERROR_STOP 1"
echo "begin; set local lock_timeout='5s'; set local statement_timeout='60s';"
cat 3-change.sql
if [ "$1" = trial ]; then cat try.sql; echo "rollback;"; else echo "commit;"; fi
