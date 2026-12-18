#!/bin/sh
# Read only. Run on the VM: sh /tmp/emptycheck/run.sh
set -e
D=/tmp/emptycheck
sudo docker cp "$D/tried.txt" hungry-prod-db:/tmp/emptycheck_tried.txt >/dev/null
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < "$D/empty.sql"
sudo docker cp hungry-prod-db:/tmp/emptycheck_new_sites.txt "$D/new_sites.txt" >/dev/null
echo "new site list saved: $D/new_sites.txt ($(grep -c '\.' "$D/new_sites.txt") sites)"
