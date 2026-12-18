#!/bin/sh
# Run on the VM: sh /tmp/sitephoto/run.sh
set -e
D=/tmp/sitephoto
sh "$D/check.sh"
sudo docker cp "$D/ok.tsv" hungry-prod-db:/tmp/sitephoto_ok.tsv >/dev/null
cp "$D/undo.sql" /tmp/sitephoto_undo.sql
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < "$D/apply.sql"
echo "done (not republished yet). Undo: sudo docker exec -i hungry-prod-db psql -U postgres < /tmp/sitephoto_undo.sql"
