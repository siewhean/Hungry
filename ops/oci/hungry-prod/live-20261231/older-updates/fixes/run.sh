#!/bin/bash
# Prints the SQL to send to the database.
#   trial     runs the change, the verify and a few timed reads, then takes everything back
#   apply     keeps the change
#   validate  after apply: checks old rows against the two new photo rules without blocking anyone
#   undo      puts back what was there (needs old-defs.sql from 2-save-old.sql in this folder)
# Nothing is kept unless the last line arrives, so a cut connection or any error changes nothing.
set -eu
cd "$(dirname "$0")"
old() { [ "$(tail -n1 old-defs.sql 2>/dev/null)" = "-- end" ] || { echo "old-defs.sql is missing or cut short" >&2; exit 3; }; }
start() { echo "\\set ON_ERROR_STOP 1"; echo "begin; set local lock_timeout='5s'; set local statement_timeout='120s';"; }
case "${1:-}" in
  trial) start; cat 3-change.sql; echo; cat 4-verify.sql; echo; cat try.sql; echo; echo "rollback;";;
  apply) old; start; cat 3-change.sql; echo; echo "commit;";;
  validate) echo "\\set ON_ERROR_STOP 1"; echo "set lock_timeout='5s'; set statement_timeout='300s';"
    echo "alter table public.dishes validate constraint dishes_media_rights_status_check;"
    echo "alter table public.dish_images validate constraint dish_images_media_rights_status_check;";;
  undo) old; start; cat undo.sql; echo; cat old-defs.sql; echo; echo "notify pgrst, 'reload schema';"; echo "commit;";;
  *) echo "use: run.sh trial|apply|validate|undo" >&2; exit 2;;
esac
