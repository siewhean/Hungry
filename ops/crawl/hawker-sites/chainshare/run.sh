#!/bin/sh
# Preview only: shows which empty chain outlets would get another outlet's menu. Changes nothing the app reads.
set -eu
cd "$(dirname "$0")"
sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < plan.sql
