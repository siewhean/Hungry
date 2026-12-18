#!/bin/sh
# Plan only. Run on the VM: sh /tmp/stallmerge/run.sh
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < /tmp/stallmerge/plan.sql
