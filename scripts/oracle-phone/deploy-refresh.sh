#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /opt/hungry-phone
docker exec -i hungry-prod-db psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d postgres <src/approved.sql > approval.tmp
test -s approval.tmp
chown 38991:38991 approval.tmp
mv -fT approval.tmp reader/approved.jsonl
docker run --rm --name hungry-phone-reader --read-only --cap-drop ALL --security-opt no-new-privileges \
  --memory 480m --cpus 1 --pids-limit 48 \
  --env-file reader.env -v "$PWD/secret:/wallet:ro,Z" -v "$PWD/reader:/state/.hungry-phone-pilot:z" hungry-phone-reader:1
test -s reader/feed.json && test ! -L reader/feed.json
mv -fT reader/feed.json web/feed.json
