-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/mascot_costumes_and_unlocks.sql
-- Singapore Noodle Collection 01 mascot costumes & 20-distinct-dish unlock tracking.
-- STRICT RULE: No Hungry+ subscription bypass. Costumes unlock ONLY at >= 20 distinct dishes.

alter table public.user_profiles
  add column if not exists equipped_costume_slug text;

create table if not exists public.user_mascot_dish_tries (
  user_id uuid not null references auth.users(id) on delete cascade,
  costume_slug text not null,
  dish_id text not null,
  tried_at timestamptz not null default now(),
  primary key (user_id, costume_slug, dish_id)
);

alter table public.user_mascot_dish_tries enable row level security;

drop policy if exists "Users can read own mascot dish tries" on public.user_mascot_dish_tries;
create policy "Users can read own mascot dish tries"
  on public.user_mascot_dish_tries
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own mascot dish tries" on public.user_mascot_dish_tries;
create policy "Users can insert own mascot dish tries"
  on public.user_mascot_dish_tries
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create table if not exists public.user_mascot_costumes (
  user_id uuid not null references auth.users(id) on delete cascade,
  costume_slug text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, costume_slug)
);

alter table public.user_mascot_costumes enable row level security;

drop policy if exists "Users can read own unlocked mascot costumes" on public.user_mascot_costumes;
create policy "Users can read own unlocked mascot costumes"
  on public.user_mascot_costumes
  for select
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.record_mascot_dish_try(
  p_costume_slug text,
  p_dish_id text
)
returns table (
  costume_slug text,
  distinct_count integer,
  unlocked boolean,
  newly_unlocked boolean
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
  v_already_unlocked boolean := false;
  v_newly_unlocked boolean := false;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_costume_slug not in (
    'laksa', 'hokkien-mee', 'char-kway-teow', 'bak-chor-mee',
    'wanton-mee', 'prawn-mee', 'mee-rebus', 'mee-siam',
    'mee-soto', 'mee-goreng', 'lor-mee', 'fishball-noodles'
  ) then
    raise exception 'invalid costume slug' using errcode = '22023';
  end if;

  insert into public.user_mascot_dish_tries (user_id, costume_slug, dish_id)
  values (v_uid, p_costume_slug, p_dish_id)
  on conflict (user_id, costume_slug, dish_id) do nothing;

  select count(*)::integer
  into v_count
  from public.user_mascot_dish_tries t
  where t.user_id = v_uid and t.costume_slug = p_costume_slug;

  select exists(
    select 1 from public.user_mascot_costumes c
    where c.user_id = v_uid and c.costume_slug = p_costume_slug
  ) into v_already_unlocked;

  if v_count >= 20 and not v_already_unlocked then
    insert into public.user_mascot_costumes (user_id, costume_slug)
    values (v_uid, p_costume_slug)
    on conflict (user_id, costume_slug) do nothing;
    v_newly_unlocked := true;
    v_already_unlocked := true;
  end if;

  return query
  select p_costume_slug, v_count, v_already_unlocked, v_newly_unlocked;
end;
$$;

revoke all on function public.record_mascot_dish_try(text, text) from public, anon;
grant execute on function public.record_mascot_dish_try(text, text) to authenticated;

create or replace function public.get_mascot_wardrobe()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_equipped text;
  v_unlocked text[];
  v_progress jsonb;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select up.equipped_costume_slug
  into v_equipped
  from public.user_profiles up
  where up.id = v_uid;

  select coalesce(array_agg(c.costume_slug order by c.unlocked_at asc), '{}'::text[])
  into v_unlocked
  from public.user_mascot_costumes c
  where c.user_id = v_uid;

  select coalesce(
    jsonb_object_agg(sub.costume_slug, sub.dish_ids),
    '{}'::jsonb
  )
  into v_progress
  from (
    select t.costume_slug, jsonb_agg(t.dish_id order by t.tried_at asc) as dish_ids
    from public.user_mascot_dish_tries t
    where t.user_id = v_uid
    group by t.costume_slug
  ) sub;

  return jsonb_build_object(
    'equipped_costume_slug', v_equipped,
    'unlocked_slugs', to_jsonb(v_unlocked),
    'tried_dish_ids_by_costume', v_progress
  );
end;
$$;

revoke all on function public.get_mascot_wardrobe() from public, anon;
grant execute on function public.get_mascot_wardrobe() to authenticated;

create or replace function public.equip_mascot_costume(
  p_costume_slug text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_costume_slug is not null then
    if not exists (
      select 1 from public.user_mascot_costumes c
      where c.user_id = v_uid and c.costume_slug = p_costume_slug
    ) then
      raise exception 'costume locked: try 20 distinct dishes of this type first'
        using errcode = '42501';
    end if;
  end if;

  update public.user_profiles
  set equipped_costume_slug = p_costume_slug
  where id = v_uid;

  return p_costume_slug;
end;
$$;

revoke all on function public.equip_mascot_costume(text) from public, anon;
grant execute on function public.equip_mascot_costume(text) to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/record_mascot_dish_try', 1, 60, 'authenticated distinct-dish mascot try'),
  ('rpc/get_mascot_wardrobe', 1, 60, 'authenticated mascot wardrobe read'),
  ('rpc/equip_mascot_costume', 1, 30, 'authenticated mascot costume equip')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- PDPA mascot data export helper for export_my_data integration.
create or replace function app_private.export_my_mascot_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'mascotDishTries',
      coalesce(
        (select jsonb_agg(to_jsonb(t)) from public.user_mascot_dish_tries t where t.user_id = v_uid),
        '[]'::jsonb
      ),
    'mascotCostumes',
      coalesce(
        (select jsonb_agg(to_jsonb(c)) from public.user_mascot_costumes c where c.user_id = v_uid),
        '[]'::jsonb
      )
  );
end;
$$;

revoke all on function app_private.export_my_mascot_data() from public, anon, authenticated;
