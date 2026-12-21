#!/bin/sh
# Loads the website menu items and the websites found for stalls, and shows which empty stalls they
# would go to. Changes nothing the app reads.
set -eu
cd "$(dirname "$0")"
LIVE="sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1"
$LIVE < load.sql
$LIVE -c "\copy app_private.site_menu_items_crawl5 from stdin" < site_items.tsv
$LIVE -c "\copy app_private.site_found_crawl5 from stdin" < found_map.tsv
$LIVE < match.sql
