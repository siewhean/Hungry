#!/usr/bin/env bash
# Puts migration 20261216230000 (smarter meal picks, and the fix for pushes not sending) on the live VM,
# and switches the push worker on. Run on the Mac from a Hungry checkout that has fetched the branch:
#   git fetch origin claude/smart-meal-push
#   bash <(git show origin/claude/smart-meal-push:ops/oci/hungry-prod/smart-push-20261216/apply.sh) trial
#   ... apply     (backs up the database first, then applies in one transaction and records the ledger row)
#   ... worker    (copies send-notifications and _shared/databaseUrl.ts to the VM, keeps the old copy in
#                  /opt/hungry-prod/backups, restarts the functions container; other functions are left alone)
#   ... vault     (stores the worker URL and token in Vault so the 10 minute job calls send-notifications)
#   ... ping      (calls the worker once from the database, the way the 10 minute job does, and shows its answer)
# Undo for apply: supabase/rollbacks/20261216230000_smart_mealtime_push.down.sql, then delete the ledger row.
# Live keeps PostGIS (and maybe pgvector) in another schema than the migration names, so the schema names
# are read from the database and substituted, as catchup-20261216 did.
set -euo pipefail
MODE="${1:?trial, apply, worker, vault or ping}"
VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
REF="${REF:-origin/claude/smart-meal-push}"
SSH=(ssh -i "$VM_KEY" -o IdentitiesOnly=yes "$VM")
DB=(docker exec -i hungry-prod-db psql -U postgres -X -v ON_ERROR_STOP=1)

schema_of() {
  "${SSH[@]}" "docker exec hungry-prod-db psql -U postgres -XAtc \"select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = '$1'\""
}

build_sql() {
  local gis vec
  gis="$(schema_of postgis)"; vec="$(schema_of vector)"
  [ -n "$gis" ] && [ -n "$vec" ] || { echo "postgis or vector extension not found" >&2; exit 1; }
  echo "-- postgis in $gis, vector in $vec" >&2
  git show "$REF:supabase/migrations/20261216230000_smart_mealtime_push.sql" | sed \
    -e "s/extensions\.st_/$gis.st_/g" \
    -e "s/extensions\.geography/$gis.geography/g" \
    -e "s/operator(extensions\.<->)/operator($gis.<->)/g" \
    -e "s/extensions\.vector/$vec.vector/g" \
    -e "s/operator(extensions\.<=>)/operator($vec.<=>)/g"
  cat <<'SQL'
insert into supabase_migrations.schema_migrations (version, name)
values ('20261216230000', 'smart_mealtime_push') on conflict do nothing;
select m as meal, public.enqueue_mealtime_notifications(m) as queued_now
from unnest(array['breakfast', 'lunch', 'dinner', 'supper']) m;
SQL
}

case "$MODE" in
  trial)
    { echo "begin;"; build_sql; echo "rollback;"; } | "${SSH[@]}" "${DB[*]}"
    echo "Trial finished and rolled back: nothing changed."
    ;;
  apply)
    "${SSH[@]}" "docker exec hungry-prod-db pg_dump -U postgres -Fc -d postgres > ~/hungry-backup-before-smart-push-20261216.dump && ls -lh ~/hungry-backup-before-smart-push-20261216.dump"
    { echo "begin;"; build_sql; echo "commit;"; } | "${SSH[@]}" "${DB[*]}"
    echo "Applied 20261216230000 on live."
    ;;
  worker)
    git archive "$REF" supabase/functions/send-notifications/index.ts supabase/functions/_shared/databaseUrl.ts \
      | "${SSH[@]}" 'set -e
        D=/opt/hungry-prod/volumes/functions
        B=/opt/hungry-prod/backups/send-notifications-before-smart-push-20261216
        T="$(mktemp -d)"
        tar -xf - -C "$T"
        mkdir -p /opt/hungry-prod/backups
        rm -rf "$B" && cp -a "$D/send-notifications" "$B"
        cp "$T/supabase/functions/send-notifications/index.ts" "$D/send-notifications/index.ts"
        [ -f "$D/_shared/databaseUrl.ts" ] || cp "$T/supabase/functions/_shared/databaseUrl.ts" "$D/_shared/databaseUrl.ts"
        rm -rf "$T"
        cd /opt/hungry-prod && docker compose restart functions >/dev/null
        echo "send-notifications updated (old copy in $B); functions restarted."'
    ;;
  vault)
    # The token is read on the VM from .env.functions and handed to psql as an environment variable
    # (\getenv): it is never printed or put on a command line. The URL is the functions container on
    # the VM's Docker network.
    "${SSH[@]}" 'NOTIFICATION_WORKER_TOKEN="$(grep "^NOTIFICATION_WORKER_TOKEN=" /opt/hungry-prod/.env.functions | cut -d= -f2-)"
      export NOTIFICATION_WORKER_TOKEN
      [ -n "$NOTIFICATION_WORKER_TOKEN" ] || { echo "NOTIFICATION_WORKER_TOKEN is not set in /opt/hungry-prod/.env.functions"; exit 1; }
      docker exec -i -e NOTIFICATION_WORKER_TOKEN hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1' <<'SQL'
\getenv token NOTIFICATION_WORKER_TOKEN
\set url 'http://functions:9000/send-notifications'
select vault.create_secret(:'token', 'notification_worker_token')
where not exists (select 1 from vault.secrets where name = 'notification_worker_token');
select vault.update_secret(id, :'token') from vault.secrets where name = 'notification_worker_token';
select vault.create_secret(:'url', 'notification_worker_url')
where not exists (select 1 from vault.secrets where name = 'notification_worker_url');
select vault.update_secret(id, :'url') from vault.secrets where name = 'notification_worker_url';
\pset format unaligned
select 'Vault set: ' || string_agg(name, ', ' order by name) from vault.secrets where name like 'notification_worker_%';
SQL
    ;;
  ping)
    "${SSH[@]}" "${DB[*]}" <<'SQL'
\pset format unaligned
\pset footer off
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'notification_worker_url'),
  headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
    'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'notification_worker_token')),
  body := jsonb_build_object('limit', 1),
  timeout_milliseconds := 60000
) as request_id \gset
select set_config('ping.id', :'request_id', false) as waiting_for_request;
-- Wait up to 65 seconds for the answer (a first call after a restart can be slow).
do $$ begin
  for i in 1..65 loop
    exit when exists (select 1 from net._http_response where id = current_setting('ping.id')::bigint);
    perform pg_sleep(1);
  end loop;
end $$;
select 'Worker answered: HTTP ' || coalesce(status_code::text, 'none') || ' ' || left(coalesce(content::text, error_msg, ''), 300)
from net._http_response where id = :request_id;
SQL
    echo "Recent worker log lines:"
    "${SSH[@]}" "docker logs --since 15m hungry-prod-functions 2>&1 | grep -i -E 'send-notifications|error|timeout' | tail -15" || true
    ;;
  *) echo "Use trial, apply, worker, vault or ping." >&2; exit 2 ;;
esac
