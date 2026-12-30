#!/bin/bash
# Prints the SQL to send to the database. "trial" takes everything back at the end, "apply" keeps it, "undo" removes it.
# Dish writes wait while this runs (a publish or an import must not be running). Reading is not blocked.
set -eu
cd "$(dirname "$0")"
start() { echo "\\set ON_ERROR_STOP 1"; echo "\\timing on"; echo "begin; set local lock_timeout='5s'; set local statement_timeout='900s';"; }
case "${1:-}" in
  trial) start; cat 3-change.sql; echo; cat 4-verify.sql; echo; cat try.sql; echo; echo "rollback;";;
  apply) start; cat 3-change.sql; echo; echo "commit;"; echo "analyze app_private.dish_labels;";;
  undo) start; cat undo.sql; echo; echo "commit;";;
  *) echo "use: run.sh trial|apply|undo" >&2; exit 2;;
esac
