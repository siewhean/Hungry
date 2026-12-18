#!/bin/sh
# Preview only. Changes nothing the app reads.
set -eu
cd "$(dirname "$0")"
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < plan.sql
