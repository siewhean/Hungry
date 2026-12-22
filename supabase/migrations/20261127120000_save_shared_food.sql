-- smoke: supabase/smoke/save_shared_food.sql

-- A previously populated rollback retains user data; reapplying reattaches it.
do $$
begin
  if to_regclass('rollback_archive.shared_food_imports') is not null
    and to_regclass('rollback_archive.shared_food_receipts') is not null then
    alter table rollback_archive.shared_food_imports set schema app_private;
    alter table rollback_archive.shared_food_receipts set schema app_private;
  end if;
end;
$$;

create table if not exists app_private.shared_food_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  source_url text check (octet_length(source_url) <= 2048),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default clock_timestamp(),
  revision integer not null default 1,
  venue_id text,
  dish_id text,
  venue_name text,
  dish_name text,
  unique (user_id, id),
  check (source_url is not null or note is not null)
);

create unique index if not exists shared_food_source_per_user
  on app_private.shared_food_imports(user_id, source_url)
  where source_url is not null;
create index if not exists shared_food_newest_per_user
  on app_private.shared_food_imports(user_id, created_at desc, id desc);

-- A replay can refer to any request that resolved to an import, including
-- requests that deduplicated against an earlier save. Tombstones hold no source data.
create table if not exists app_private.shared_food_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  import_id uuid,
  fingerprint bytea,
  deleted_at timestamptz,
  primary key (user_id, request_id),
  foreign key (user_id, import_id) references app_private.shared_food_imports(user_id, id) on delete cascade,
  check (
    (import_id is not null and fingerprint is not null and deleted_at is null)
    or (import_id is null and fingerprint is null and deleted_at is not null)
  )
);

create index if not exists shared_food_receipts_by_import
  on app_private.shared_food_receipts(user_id, import_id) where import_id is not null;
create index if not exists shared_food_receipt_expiry
  on app_private.shared_food_receipts(deleted_at) where deleted_at is not null;

alter table app_private.shared_food_imports enable row level security;
alter table app_private.shared_food_receipts enable row level security;
revoke all on app_private.shared_food_imports, app_private.shared_food_receipts
  from public, anon, authenticated;

create function app_private.shared_food_json(p_row app_private.shared_food_imports)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id, 'request_id', p_row.request_id, 'source_url', p_row.source_url,
    'note', p_row.note, 'created_at', p_row.created_at, 'revision', p_row.revision,
    'venue_id', p_row.venue_id, 'dish_id', p_row.dish_id,
    'venue_name', p_row.venue_name, 'dish_name', p_row.dish_name
  );
$$;

create function app_private.shared_food_owner(p_expected_owner uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or v_user is distinct from p_expected_owner then
    raise insufficient_privilege using message = 'Shared food account changed';
  end if;
  return v_user;
end;
$$;

create function app_private.lock_shared_food_owner(p_expected_owner uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid := app_private.shared_food_owner(p_expected_owner);
begin
  perform pg_advisory_xact_lock(hashtextextended('shared-food:' || v_user::text, 0));
  return v_user;
end;
$$;

create function app_private.save_shared_food(
  p_expected_owner uuid, p_request_id uuid, p_source_url text, p_source_key text, p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_note text := nullif(regexp_replace(p_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_import app_private.shared_food_imports%rowtype;
  v_receipt app_private.shared_food_receipts%rowtype;
  v_fingerprint bytea;
begin
  v_user := app_private.lock_shared_food_owner(p_expected_owner);
  if app_private.account_is_deactivated(v_user) then
    raise insufficient_privilege using message = 'Shared food saving is unavailable';
  end if;

  if p_request_id is null or char_length(p_note) > 1000
    or (p_source_url is null and v_note is null)
    or p_source_url is distinct from p_source_key
    or (p_source_url is not null and (
      octet_length(p_source_url) > 2048
      or p_source_url !~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?([/?#]|$)'
      or p_source_url ~ '^https://[^/?#]+[.](local|localhost)([/?#]|$)'
      or p_source_url ~* '%(00|0a|0d)'
      or p_source_url ~ '[[:space:][:cntrl:]]'
      or strpos(p_source_url, chr(92)) > 0
      or p_source_url ~* '[?&#]([^=&#]*%[0-9a-f]{2}[^=&#]*|access[_-]?token|auth[_-]?token|id_token|auth|authorization|token|signature|sig|password|credential|key|api[_-]?key|x-amz-[a-z-]+|x-goog-[a-z-]+)='
    ))
  then
    raise invalid_parameter_value using message = 'Invalid shared food source or note';
  end if;

  v_fingerprint := sha256(convert_to(jsonb_build_array(p_source_url, v_note)::text, 'UTF8'));
  select * into v_receipt from app_private.shared_food_receipts
  where user_id = v_user and request_id = p_request_id;

  if found then
    if v_receipt.import_id is null then
      return null;
    end if;
    if v_receipt.fingerprint is distinct from v_fingerprint then
      raise invalid_parameter_value using message = 'Shared food request was already used';
    end if;
    select * into strict v_import from app_private.shared_food_imports
    where user_id = v_user and id = v_receipt.import_id;
    return app_private.shared_food_json(v_import);
  end if;

  if p_source_url is not null then
    select * into v_import from app_private.shared_food_imports
    where user_id = v_user and source_url = p_source_url;
  end if;

  if v_import.id is null then
    insert into app_private.shared_food_imports(user_id, request_id, source_url, note)
    values (v_user, p_request_id, p_source_url, v_note)
    returning * into v_import;
  end if;

  insert into app_private.shared_food_receipts(user_id, request_id, import_id, fingerprint)
  values (v_user, p_request_id, v_import.id, v_fingerprint);
  return app_private.shared_food_json(v_import);
end;
$$;

create function app_private.list_shared_food(
  p_expected_owner uuid, p_before timestamptz, p_before_id uuid, p_limit integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := app_private.shared_food_owner(p_expected_owner);
  v_page jsonb;
begin
  if (p_before is null) <> (p_before_id is null)
    or (p_before is not null and not isfinite(p_before))
    or p_limit is null or p_limit not between 1 and 50 then
    raise invalid_parameter_value using message = 'Invalid shared food page';
  end if;

  select coalesce(jsonb_agg(app_private.shared_food_json(page.item) order by page.created_at desc, page.id desc), '[]'::jsonb)
  into v_page
  from (
    select i as item, i.created_at, i.id
    from app_private.shared_food_imports i
    where i.user_id = v_user
      and (p_before is null or (i.created_at, i.id) < (p_before, p_before_id))
    order by i.created_at desc, i.id desc
    limit p_limit
  ) page;
  return v_page;
end;
$$;

create function app_private.get_shared_food(p_expected_owner uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := app_private.shared_food_owner(p_expected_owner);
begin
  return (
    select app_private.shared_food_json(i)
    from app_private.shared_food_imports i
    where i.user_id = v_user and i.id = p_id
  );
end;
$$;

create function app_private.confirm_shared_food(
  p_expected_owner uuid, p_id uuid, p_revision integer, p_venue_id text, p_dish_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_import app_private.shared_food_imports%rowtype;
  v_release uuid;
  v_venue_name text;
  v_dish_name text;
begin
  v_user := app_private.lock_shared_food_owner(p_expected_owner);
  if app_private.account_is_deactivated(v_user) then
    raise insufficient_privilege using message = 'Shared food saving is unavailable';
  end if;
  if p_revision is null or p_revision < 1 or p_venue_id is null
    or p_venue_id = '' or octet_length(p_venue_id) > 200
    or p_dish_id = '' or octet_length(p_dish_id) > 200 then
    raise invalid_parameter_value using message = 'Invalid shared food confirmation';
  end if;

  select * into v_import from app_private.shared_food_imports
  where user_id = v_user and id = p_id;
  if not found then
    return null;
  end if;

  -- An exact confirmation replay must not restore Saved entries removed later.
  if v_import.venue_id = p_venue_id and v_import.dish_id is not distinct from p_dish_id then
    return app_private.shared_food_json(v_import);
  end if;
  if v_import.revision <> p_revision then
    raise serialization_failure using message = 'Shared food changed. Reload and confirm again.';
  end if;

  v_release := public.catalog_raw_release_for_read(null);
  select v.name into v_venue_name
    from public.venues v
    join public.catalog_raw_venue_cards card on card.release_id = v_release and card.id = v.id
    where v.id = p_venue_id
      and not exists (
        select 1 from app_private.catalog_excluded_venues hidden where hidden.venue_id = v.id
      )
    for share of v;
  if not found then
    raise invalid_parameter_value using message = 'Selected place is unavailable';
  end if;

  if p_dish_id is not null then
    select d.name into v_dish_name
      from public.dishes d
      join public.catalog_raw_dish_cards card
        on card.release_id = v_release and card.id = d.id and card.venue_id = d.venue_id
      where d.id = p_dish_id and d.venue_id = p_venue_id
        and d.archived_at is null and not d.merchant_draft
        and public.catalog_menu_is_displayable(
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
        )
      for share of d;
    if not found then
      raise invalid_parameter_value using message = 'Selected dish is unavailable at this place';
    end if;
  end if;

  perform app_private.upsert_stall_interaction(
    p_stall_id => p_venue_id, p_is_saved => true, p_is_tried => null, p_is_reviewed => null
  );
  if p_dish_id is not null then
    insert into public.user_favourite_dishes(user_id, dish_id)
    values (v_user, p_dish_id)
    on conflict (user_id, dish_id) do nothing;
  end if;

  update app_private.shared_food_imports
  set venue_id = p_venue_id, dish_id = p_dish_id, venue_name = v_venue_name,
      dish_name = v_dish_name, revision = revision + 1
  where user_id = v_user and id = p_id
  returning * into strict v_import;
  return app_private.shared_food_json(v_import);
end;
$$;

create function app_private.delete_shared_food(p_expected_owner uuid, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  v_user := app_private.lock_shared_food_owner(p_expected_owner);
  update app_private.shared_food_receipts
  set import_id = null, fingerprint = null, deleted_at = clock_timestamp()
  where user_id = v_user and import_id = p_id;
  delete from app_private.shared_food_imports where user_id = v_user and id = p_id;
  return found;
end;
$$;

create function public.save_shared_food(
  p_expected_owner uuid, p_request_id uuid, p_source_url text, p_source_key text, p_note text
)
returns jsonb language sql security invoker set search_path = ''
as $$ select app_private.save_shared_food(p_expected_owner, p_request_id, p_source_url, p_source_key, p_note); $$;

create function public.list_shared_food(
  p_expected_owner uuid, p_before timestamptz, p_before_id uuid, p_limit integer
)
returns jsonb language sql security invoker set search_path = ''
as $$ select app_private.list_shared_food(p_expected_owner, p_before, p_before_id, p_limit); $$;

create function public.get_shared_food(p_expected_owner uuid, p_id uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select app_private.get_shared_food(p_expected_owner, p_id); $$;

create function public.confirm_shared_food(
  p_expected_owner uuid, p_id uuid, p_revision integer, p_venue_id text, p_dish_id text
)
returns jsonb language sql security invoker set search_path = ''
as $$ select app_private.confirm_shared_food(p_expected_owner, p_id, p_revision, p_venue_id, p_dish_id); $$;

create function public.delete_shared_food(p_expected_owner uuid, p_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select app_private.delete_shared_food(p_expected_owner, p_id); $$;

create function app_private.export_shared_food()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(app_private.shared_food_json(i) order by i.created_at desc, i.id desc), '[]'::jsonb)
  from app_private.shared_food_imports i
  where i.user_id = auth.uid();
$$;

create or replace function public.export_my_data()
returns jsonb
language sql
volatile
security invoker
set search_path = public, app_private
as $$
  select jsonb_set(
    jsonb_set(export.document, '{data,sharedFood}', app_private.export_shared_food()),
    '{categories}', coalesce(export.document -> 'categories', '[]'::jsonb) || jsonb_build_array('sharedFood')
  )
  from (select app_private.export_my_data() as document) export;
$$;

revoke all on function
  app_private.shared_food_json(app_private.shared_food_imports),
  app_private.shared_food_owner(uuid),
  app_private.lock_shared_food_owner(uuid),
  app_private.export_shared_food(),
  app_private.save_shared_food(uuid, uuid, text, text, text),
  app_private.list_shared_food(uuid, timestamptz, uuid, integer),
  app_private.get_shared_food(uuid, uuid),
  app_private.confirm_shared_food(uuid, uuid, integer, text, text),
  app_private.delete_shared_food(uuid, uuid)
from public, anon, authenticated;

grant execute on function
  app_private.export_shared_food(),
  app_private.save_shared_food(uuid, uuid, text, text, text),
  app_private.list_shared_food(uuid, timestamptz, uuid, integer),
  app_private.get_shared_food(uuid, uuid),
  app_private.confirm_shared_food(uuid, uuid, integer, text, text),
  app_private.delete_shared_food(uuid, uuid)
to authenticated;

revoke all on function public.save_shared_food(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.list_shared_food(uuid, timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.get_shared_food(uuid, uuid) from public, anon, authenticated;
revoke all on function public.confirm_shared_food(uuid, uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.delete_shared_food(uuid, uuid) from public, anon, authenticated;
grant execute on function public.save_shared_food(uuid, uuid, text, text, text) to authenticated;
grant execute on function public.list_shared_food(uuid, timestamptz, uuid, integer) to authenticated;
grant execute on function public.get_shared_food(uuid, uuid) to authenticated;
grant execute on function public.confirm_shared_food(uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.delete_shared_food(uuid, uuid) to authenticated;

grant execute on function app_private.export_shared_food() to service_role;

insert into app_private.request_rate_rules(route, anon_per_minute, user_per_minute, note) values
  ('rpc/save_shared_food', null, 30, 'private shared food intake'),
  ('rpc/list_shared_food', null, 60, 'private shared food page'),
  ('rpc/get_shared_food', null, 60, 'private shared food detail'),
  ('rpc/confirm_shared_food', null, 30, 'private shared food confirmation'),
  ('rpc/delete_shared_food', null, 30, 'private shared food deletion');

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'prune-shared-food-receipts',
      '37 3 * * *',
      $job$delete from app_private.shared_food_receipts where deleted_at < now() - interval '30 days'$job$
    );
  end if;
end;
$$;
