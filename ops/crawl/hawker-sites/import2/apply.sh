#!/bin/sh
set -eu
cd "$(dirname "$0")"
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < apply.sql
cp undo.sql /tmp/sitemenu2_undo.sql
echo "done (not republished yet). Undo: sudo docker exec -i hungry-prod-db psql -U postgres < /tmp/sitemenu2_undo.sql"
