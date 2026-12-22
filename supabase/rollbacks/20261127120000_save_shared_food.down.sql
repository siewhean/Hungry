-- expect-row-loss: app_private.request_rate_rules
-- Share records with data are archived by a production rollback. Disable the client
-- flag during an incident to preserve normal reads without moving private records.

create or replace function public.export_my_data()
returns jsonb
language sql
volatile
security invoker
set search_path = public, app_private
as $$
  select app_private.export_my_data();
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'prune-shared-food-receipts') then
      perform cron.unschedule('prune-shared-food-receipts');
    end if;
  end if;
end;
$$;

delete from app_private.request_rate_rules where route in (
  'rpc/save_shared_food', 'rpc/list_shared_food', 'rpc/get_shared_food',
  'rpc/confirm_shared_food', 'rpc/delete_shared_food'
);

drop function public.save_shared_food(uuid, uuid, text, text, text);
drop function public.list_shared_food(uuid, timestamptz, uuid, integer);
drop function public.get_shared_food(uuid, uuid);
drop function public.confirm_shared_food(uuid, uuid, integer, text, text);
drop function public.delete_shared_food(uuid, uuid);
drop function app_private.save_shared_food(uuid, uuid, text, text, text);
drop function app_private.list_shared_food(uuid, timestamptz, uuid, integer);
drop function app_private.get_shared_food(uuid, uuid);
drop function app_private.confirm_shared_food(uuid, uuid, integer, text, text);
drop function app_private.delete_shared_food(uuid, uuid);
drop function app_private.export_shared_food();
drop function app_private.lock_shared_food_owner(uuid);
drop function app_private.shared_food_owner(uuid);
drop function app_private.shared_food_json(app_private.shared_food_imports);

do $$
begin
  if exists (select 1 from app_private.shared_food_imports)
    or exists (select 1 from app_private.shared_food_receipts) then
    create schema if not exists rollback_archive;
    revoke all on schema rollback_archive from public, anon, authenticated;
    alter table app_private.shared_food_imports set schema rollback_archive;
    alter table app_private.shared_food_receipts set schema rollback_archive;
  else
    drop table app_private.shared_food_receipts;
    drop table app_private.shared_food_imports;
  end if;
end;
$$;
