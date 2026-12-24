-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/onboarding_preferences_and_photo_picks.sql
-- Keep the onboarding schedule on the account and apply a retryable batch of taste signals.
alter table public.user_profiles
  add column usual_areas text[] not null default '{}',
  add column meal_times jsonb not null default '{}';

create table app_private.onboarding_feedback_batches (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  batch_id uuid not null,
  primary key (user_id, batch_id)
);
revoke all on app_private.onboarding_feedback_batches from public, anon, authenticated;

create function app_private.record_onboarding_dish_feedback(p_input jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.user_profiles%rowtype;
  v_batch uuid;
  v_areas jsonb := p_input -> 'usual_areas';
  v_times jsonb := p_input -> 'meal_times';
  v_liked jsonb := coalesce(p_input -> 'liked', '[]'::jsonb);
  v_passed jsonb := coalesce(p_input -> 'passed', '[]'::jsonb);
begin
  if v_user is null or p_input ->> 'user_id' is distinct from v_user::text then
    raise exception 'Onboarding preferences belong to the signed-in account.' using errcode = '42501';
  end if;
  v_batch := (p_input ->> 'batch_id')::uuid;
  if v_batch is null then
    select * into strict v_profile from public.user_profiles where id = v_user;
    return jsonb_build_object('usual_areas', v_profile.usual_areas, 'meal_times', v_profile.meal_times);
  end if;
  if jsonb_typeof(v_liked) <> 'array' or jsonb_typeof(v_passed) <> 'array' then
    raise exception 'Dish feedback must be an array.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_liked) > 30 or jsonb_array_length(v_passed) > 30
    or exists (
      select 1 from jsonb_array_elements(v_liked || v_passed) t(value)
      where jsonb_typeof(t.value) <> 'string' or length(t.value #>> '{}') not between 1 and 200
    ) then
    raise exception 'Dish feedback is malformed or exceeds 60 signals.' using errcode = '22023';
  end if;
  if v_areas is not null then
    if jsonb_typeof(v_areas) <> 'array' then
      raise exception 'Usual areas must be an array.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_areas) > 3 or exists (
      select 1 from jsonb_array_elements(v_areas) a(value)
      where jsonb_typeof(a.value) <> 'string' or (a.value #>> '{}') !~ '^[a-z0-9-]{1,64}$'
    ) then
      raise exception 'Choose up to three area IDs.' using errcode = '22023';
    end if;
  end if;
  if v_times is not null then
    if jsonb_typeof(v_times) <> 'object' then
      raise exception 'Meal times must be an object.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_each(v_times) m
      where m.key not in ('breakfast', 'lunch', 'dinner', 'supper')
         or jsonb_typeof(m.value) <> 'string'
         or (m.value #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    ) then
      raise exception 'Meal times must use Singapore local time in HH:MM.' using errcode = '22023';
    end if;
  end if;

  -- Per-account order for overlapping batches and the same id after a lost response.
  perform 1 from public.user_profiles where id = v_user for no key update;
  insert into app_private.onboarding_feedback_batches (user_id, batch_id)
  values (v_user, v_batch) on conflict do nothing;
  if found then
    if v_areas is not null or v_times is not null then
      update public.user_profiles
      set usual_areas = case when v_areas is null then usual_areas else array(
        select value from jsonb_array_elements_text(v_areas) with ordinality a(value, position)
        group by value order by min(position)
      ) end,
          meal_times = coalesce(v_times, meal_times)
      where id = v_user;
    end if;
    insert into public.taste_interaction_events (user_id, type, surface, dish_id, applied, metadata)
    select v_user, case when v_passed ? d.id then 'dismissed' else 'dish_like' end,
      'home', d.id, true, jsonb_build_object('source', 'onboarding', 'batch_id', v_batch)
    from public.dishes d
    join (select distinct jsonb_array_elements_text(v_liked || v_passed) as id) selected on selected.id = d.id
    where d.archived_at is null and not d.merchant_draft;
  end if;
  select * into strict v_profile from public.user_profiles where id = v_user;
  return jsonb_build_object('usual_areas', v_profile.usual_areas, 'meal_times', v_profile.meal_times);
end;
$$;
revoke all on function app_private.record_onboarding_dish_feedback(jsonb) from public, anon, authenticated;
grant execute on function app_private.record_onboarding_dish_feedback(jsonb) to authenticated;

create function public.record_onboarding_dish_feedback(p_input jsonb)
returns jsonb
language sql
volatile
set search_path = pg_catalog, app_private
as $$
  select app_private.record_onboarding_dish_feedback(p_input);
$$;
revoke all on function public.record_onboarding_dish_feedback(jsonb) from public, anon;
grant execute on function public.record_onboarding_dish_feedback(jsonb) to authenticated;

-- Onboarding runs before sign-up. Read a fixed public launch-zone sample with explicitly
-- display-approved dish photos. Release membership and current live holds both apply.
create function app_private.get_onboarding_zone_dishes()
returns jsonb
language sql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
  with candidates as (
    select d.id, d.name, d.venue_id, v.name as venue_name, d.building_id, b.name as building_name,
      d.price, d.price_range, c.dietary_flags, coalesce(v.latitude, b.latitude) as latitude,
      coalesce(v.longitude, b.longitude) as longitude, z.sort_order,
      coalesce(photo.primary_url, media.url) as image_url,
      row_number() over (partition by d.building_id order by d.review_count desc, d.id) as place_rank,
      dv.sweet, dv.spicy, dv.sour, dv.salty, dv.rich, dv.aromatic
    from public.launch_zone_places z
    join public.buildings b on b.id = z.building_id
    join public.dishes d on d.building_id = b.id
    join public.venues v on v.id = d.venue_id
    join public.catalog_raw_dish_cards c on c.id = d.id and c.building_id = z.building_id
    join public.catalog_releases r on r.id = c.release_id and r.status = 'active'
    left join public.dish_taste_vectors dv on dv.dish_id = d.id
    cross join lateral (
      select public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as primary_url
    ) photo
    left join lateral (
      select public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) as url
      from public.dish_images di
      where di.dish_id = d.id and photo.primary_url is null
        and public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) is not null
      order by di.sort_order, di.id
      limit 1
    ) media on true
    where d.archived_at is null and not d.merchant_draft
      and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id)
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and coalesce(photo.primary_url, media.url) is not null
    order by place_rank, z.sort_order, d.id
    limit 72
  )
  select coalesce(jsonb_agg(to_jsonb(candidates) - 'sort_order' - 'place_rank'
    order by place_rank, sort_order, id), '[]'::jsonb)
  from candidates;
$$;
revoke all on function app_private.get_onboarding_zone_dishes() from public, anon, authenticated;
grant execute on function app_private.get_onboarding_zone_dishes() to anon, authenticated;

create function public.get_onboarding_zone_dishes()
returns jsonb
language sql
volatile
set search_path = pg_catalog, app_private
as $$
  select app_private.get_onboarding_zone_dishes();
$$;
revoke all on function public.get_onboarding_zone_dishes() from public, anon;
grant execute on function public.get_onboarding_zone_dishes() to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/get_onboarding_zone_dishes', 12, 30, 'bounded display-approved launch-zone picks'),
  ('rpc/record_onboarding_dish_feedback', null, 12, 'own onboarding preferences and taste batch');
notify pgrst, 'reload schema';
