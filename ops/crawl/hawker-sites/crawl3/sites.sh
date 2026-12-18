#!/bin/sh
# Read only. Run on the VM: sh /tmp/emptycheck/sites.sh
set -e
D=/tmp/emptycheck
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < "$D/sites.sql"
sudo docker cp hungry-prod-db:/tmp/emptycheck_crawl_sites.txt "$D/crawl_sites.txt" >/dev/null
sed -i 's/^ *//; /^$/d' "$D/crawl_sites.txt"
echo "crawl list saved: $D/crawl_sites.txt ($(wc -l < "$D/crawl_sites.txt") sites)"
