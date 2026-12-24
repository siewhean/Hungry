#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGDATABASE PGSERVICE PGSERVICEFILE PGOPTIONS
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
fixture="$(mktemp -d)"
cleanup() {
  if [ -f "$fixture/db/postmaster.pid" ]; then
    pg_ctl -D "$fixture/db" -m fast stop >/dev/null
  fi
  rm -rf "$fixture"
}
trap cleanup EXIT
initdb -D "$fixture/db" -A trust >/dev/null
pg_ctl -D "$fixture/db" -l "$fixture/server.log" -o "-c listen_addresses='' -k '$fixture'" -w start >/dev/null
query() { psql -X -v ON_ERROR_STOP=1 -h "$fixture" -d postgres "$@"; }
old='https://source.example.test/storage/v1/'
new='https://target.example.test/storage/v1/'

query -q -c 'create schema auth; create table auth.users(id integer primary key, profile jsonb); create table public.venues(id integer primary key, name text, logo_url text);'
query -q -1 -f "$repo/scripts/db/sql/move-empty-target.sql"
query -q -c "insert into public.venues values (1,'Original','${old}object/public/photos/copy.png');"
if query -q -1 -f "$repo/scripts/db/sql/move-empty-target.sql" >"$fixture/rejection.log" 2>&1; then
  echo 'Expected populated destination to be rejected' >&2
  exit 1
fi
grep -q 'move destination must be empty' "$fixture/rejection.log"
[ "$(query -At -c 'select name from public.venues')" = Original ]

normalized="$(query -At -f "$repo/scripts/db/sql/rowstats.sql" -c "select h from pg_temp.hungry_rowstats(true, '$old', '$new') where tbl='public.venues'")"
query -q -c "update public.venues set logo_url='${new}object/public/photos/copy.png';"
actual="$(query -At -f "$repo/scripts/db/sql/rowstats.sql" -c "select h from pg_temp.hungry_rowstats(true) where tbl='public.venues'")"
[ "$normalized" = "$actual" ]
query -q -c "update public.venues set name='Changed';"
changed="$(query -At -f "$repo/scripts/db/sql/rowstats.sql" -c "select h from pg_temp.hungry_rowstats(true) where tbl='public.venues'")"
[ "$normalized" != "$changed" ]

printf '%s\n' "-- outside COPY ${old}example" 'COPY "auth"."users" ("id", "profile") FROM stdin;' \
  "1	{\"avatar\":\"${old}object/photo.jpg\",\"other\":\"https://source.example.test/profile\"}" '\.' |
  awk -v old="$old" -v new="$new" -f "$repo/scripts/db/rewrite-storage-copy.awk" >"$fixture/copy.sql"
grep -Fq -- "-- outside COPY ${old}example" "$fixture/copy.sql"
query -q -f "$fixture/copy.sql"
[ "$(query -At -c "select profile ->> 'avatar' from auth.users")" = "${new}object/photo.jpg" ]
[ "$(query -At -c "select profile ->> 'other' from auth.users")" = 'https://source.example.test/profile' ]
printf '%s\n' 'Move target guard and cross-column storage verification passed.'
