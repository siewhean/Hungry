#!/bin/sh
# Loads the stall website menu items and shows which live stalls they would go to. Changes nothing the app reads.
set -eu
cd "$(dirname "$0")"
LIVE="sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1"
$LIVE < load.sql
$LIVE -c "\copy app_private.site_menu_items_20261218 from stdin" < site_items.tsv
$LIVE < match.sql
