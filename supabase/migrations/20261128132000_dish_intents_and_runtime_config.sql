-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/dish_intents_and_runtime_config.sql
create table app_private.dish_intent_versions (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  dish_id text not null,
  kind text not null check (kind in ('save','tried')),
  occurred_at timestamptz not null,
  operation_id uuid not null,
  primary key (user_id, dish_id, kind)
);

create function public.apply_dish_intent(
  p_operation_id uuid, p_owner_id uuid, p_kind text, p_dish_id text, p_desired boolean,
  p_client_occurred_at timestamptz
)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or v_user is distinct from p_owner_id then
    raise exception 'Your account changed. Please sign in again.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('save','tried')
     or nullif(btrim(p_dish_id), '') is null or length(p_dish_id) > 200
     or p_desired is null or p_operation_id is null or p_client_occurred_at is null
     or p_client_occurred_at > now() + interval '5 minutes' then
    raise exception 'Invalid dish intent.' using errcode = '22023';
  end if;

  insert into app_private.dish_intent_versions as versions
    (user_id, dish_id, kind, occurred_at, operation_id)
  values (v_user, p_dish_id, p_kind, p_client_occurred_at, p_operation_id)
  on conflict (user_id, dish_id, kind) do update set
    occurred_at = excluded.occurred_at, operation_id = excluded.operation_id
  where versions.operation_id <> excluded.operation_id
    and (versions.occurred_at, versions.operation_id) < (excluded.occurred_at, excluded.operation_id);
  if not found then
    return exists (
      select 1 from app_private.dish_intent_versions
      where user_id = v_user and dish_id = p_dish_id and kind = p_kind
        and operation_id = p_operation_id
    );
  end if;

  if p_kind = 'tried' then
    perform public.set_dish_tried(p_dish_id, p_desired);
  elsif p_desired then
    insert into public.user_favourite_dishes (user_id, dish_id)
    values (v_user, p_dish_id) on conflict (user_id, dish_id) do nothing;
  else
    delete from public.user_favourite_dishes where user_id = v_user and dish_id = p_dish_id;
  end if;
  return true;
end;
$$;

revoke all on function public.apply_dish_intent(uuid,uuid,text,text,boolean,timestamptz) from public, anon;
grant execute on function public.apply_dish_intent(uuid,uuid,text,text,boolean,timestamptz) to authenticated;

create table app_private.app_runtime_config (
  platform text primary key check (platform in ('ios', 'android', 'web')),
  min_supported_version text not null check (min_supported_version ~ '^[0-9]{1,5}(\.[0-9]{1,5}){0,2}$')
);
insert into app_private.app_runtime_config (platform, min_supported_version)
values ('ios','0.0.0'), ('android','0.0.0'), ('web','0.0.0');

create function public.get_app_runtime_config()
returns table(platform text, min_supported_version text)
language sql volatile security definer set search_path = ''
as $$ select platform, min_supported_version from app_private.app_runtime_config $$;

revoke all on function public.get_app_runtime_config() from public;
grant execute on function public.get_app_runtime_config() to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/apply_dish_intent', 1, 90, 'durable save and tried writes'),
       ('rpc/get_app_runtime_config', 30, 45, 'minimum supported app version');
