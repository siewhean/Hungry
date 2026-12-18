#!/bin/sh
# Run on the VM after run.sh: sh /tmp/stallmerge/apply.sh
set -e
cp /tmp/stallmerge/undo.sql /tmp/stallmerge_undo.sql
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < /tmp/stallmerge/merge.sql
echo "done (not republished yet). Undo: sudo docker exec -i hungry-prod-db psql -U postgres < /tmp/stallmerge_undo.sql"
