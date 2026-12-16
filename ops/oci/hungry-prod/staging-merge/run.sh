#!/bin/sh
# Brings brand-site and spreadsheet menus from hungry-staging-db to live, only for live stalls with no priced menu.
# Adds new dish rows only; existing rows are not changed. Photos stay hidden. Does not republish.
set -eu
cd "$(dirname "$0")"
STG="sudo docker exec -i hungry-staging-db psql -U postgres -X -q -v ON_ERROR_STOP=1"
LIVE="sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1"
echo "== choosing dishes on live"
$LIVE < pick.sql
$LIVE -c "\copy (select id from app_private.stg_import_ids) to stdout" > ids.txt
echo "ids: $(wc -l < ids.txt)"
sudo docker cp ids.txt hungry-staging-db:/tmp/stg_ids.txt
sudo docker cp export.sql hungry-staging-db:/tmp/stg_export.sql
$LIVE <<'SQL'
drop table if exists app_private.stg_import_rows;
create table app_private.stg_import_rows (id text, venue_id text, name text, description text, image_url text, price numeric,
  course text, source_type text, source_confidence numeric, menu_rights_status text, menu_source_url text, price_confidence text);
SQL
echo "== copying rows from staging"
sudo docker exec hungry-staging-db psql -U postgres -X -q -v ON_ERROR_STOP=1 -f /tmp/stg_export.sql \
  | $LIVE -c "\copy app_private.stg_import_rows from stdin"
$LIVE -c "select count(*) as rows_copied from app_private.stg_import_rows"
echo "== adding to live"
$LIVE < insert.sql
cp undo.sql /tmp/stgmerge_undo.sql
echo "done (not republished yet). Undo: sudo docker exec -i hungry-prod-db psql -U postgres < /tmp/stgmerge_undo.sql"
