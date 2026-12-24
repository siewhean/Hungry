-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/audit_p0_integrity_fixes.sql
-- Consolidated P0 database integrity fixes from full audit & rate-limit gate.

-- 1. Ensure notification_receipts.token_updated_at exists on environments where the table pre-dated it.
alter table public.notification_receipts
  add column if not exists token_updated_at timestamptz;

update public.notification_receipts
set token_updated_at = coalesce(checked_at, created_at, now())
where token_updated_at is null;

-- 2. Rate-limited RPCs must be VOLATILE so PostgREST does not run them read-only.
alter function public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
) volatile;

alter function public.get_venue_summaries(text[]) volatile;

alter function public.get_item_details(text[], text[]) volatile;

-- 3. Eval harness submission is authenticated-only (never anon).
revoke execute on function public.submit_taste_eval_session(
  text,
  text,
  text[],
  text[],
  jsonb,
  numeric,
  numeric,
  smallint,
  text[],
  jsonb
) from public, anon;

-- 4. Revoke direct anon execution on internal catalog helpers and mark rate-limited RPCs VOLATILE.
revoke execute on function public.catalog_discovery_candidate_venues_r42(
  text,
  extensions.geography,
  double precision,
  integer,
  text
) from public, anon;

revoke execute on function public.catalog_entity_has_whole_hold_r32(text, text) from public, anon;

revoke execute on function public.dish_is_consumer_publishable_r32(
  text,
  text,
  timestamptz,
  boolean,
  boolean,
  text,
  text,
  text,
  text,
  text
) from public, anon;

revoke execute on function public.effective_availability_valid_until_r32(
  text,
  date,
  text,
  date
) from public, anon;

alter function public.get_catalog_publication_version() volatile;
alter function public.get_public_dish_venue_labels(text[], text[]) volatile;
alter function public.get_saved_dish_cards(text[]) volatile;
alter function public.get_stall_stamp_facts(text[]) volatile;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/get_catalog_publication_version', 60, 180, 'catalog publication version check'),
  ('rpc/get_public_dish_venue_labels', 60, 180, 'public dish/venue label hydration'),
  ('rpc/get_saved_dish_cards', 30, 120, 'saved dish cards batch hydration'),
  ('rpc/get_stall_stamp_facts', 30, 120, 'stall passport stamp facts'),
  ('rpc/delete_review', 1, 20, 'owner-scoped review delete with optional post delete')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- 5. Replace implicit trigger cascade with explicit delete_review(p_review_id, p_delete_post) RPC.
drop trigger if exists delete_linked_post_for_review on public.reviews;

create or replace function public.delete_review(
  p_review_id uuid,
  p_delete_post boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_delete_post then
    update public.posts
    set deleted_at = now()
    where review_id = p_review_id
      and author_id = v_uid
      and deleted_at is null;
  end if;

  delete from public.reviews
  where id = p_review_id
    and user_id = v_uid;

  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.delete_review(uuid, boolean) from public, anon;
grant execute on function public.delete_review(uuid, boolean) to authenticated;

-- 6. Guard post_reports digest routing (>= 7-day non-merchant guard) if post_reports exists.
create or replace function public.enqueue_post_report_digest(p_post_id uuid, p_reason text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_account_age interval;
  v_is_merchant boolean := false;
begin
  if v_uid is null then
    return false;
  end if;

  select (now() - u.created_at)
  into v_account_age
  from auth.users u
  where u.id = v_uid;

  select exists(
    select 1 from public.merchant_members mm where mm.user_id = v_uid
  ) into v_is_merchant;

  if v_is_merchant or v_account_age is null or v_account_age < interval '7 days' then
    return false;
  end if;

  if to_regclass('public.post_reports') is not null then
    insert into public.post_reports (post_id, reporter_id, reason)
    values (p_post_id, v_uid, left(coalesce(nullif(btrim(p_reason), ''), 'reported'), 240))
    on conflict do nothing;
  end if;

  return true;
end;
$$;

revoke all on function public.enqueue_post_report_digest(uuid, text) from public, anon;
grant execute on function public.enqueue_post_report_digest(uuid, text) to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/enqueue_post_report_digest', 1, 10, 'post report digest with 7-day non-merchant guard')
on conflict (route) do nothing;

-- 7. Filter enqueue_mealtime_notifications by dietary_preferences, user_taste_vectors, and p_meal.
create or replace function public.enqueue_mealtime_notifications(p_meal text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := now() at time zone 'Asia/Singapore';
  v_count integer;
begin
  if p_meal not in ('breakfast', 'lunch', 'dinner', 'supper') then
    raise exception 'invalid mealtime' using errcode = '22023';
  end if;

  with due as materialized (
    select
      up.id,
      up.usual_areas,
      coalesce(up.dietary_preferences, '{}'::text[]) as dietary_preferences,
      utv.taste_vector as user_vector
    from public.user_profiles up
    join public.notification_preferences np
      on np.user_id = up.id
      and np.push_enabled
      and np.mealtime_suggestions
    left join public.user_taste_vectors utv
      on utv.user_id = up.id
    where case
      when (up.meal_times ->> p_meal) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        then (up.meal_times ->> p_meal)::time between
          greatest(date_trunc('day', v_local), v_local - interval '10 minutes')::time
          and v_local::time
      else false
    end
      and cardinality(up.usual_areas) > 0
      and exists(select 1 from public.user_push_tokens t where t.user_id = up.id)
      and not exists (
        select 1 from public.user_activity_days ad
        where ad.user_id = up.id and ad.activity_date = v_local::date
      )
      and not exists (
        select 1 from public.notification_jobs j
        where j.dedupe_key = concat_ws(':', up.id, 'mealtime', v_local::date, p_meal)
      )
  ),
  choices as (
    select
      u.id as user_id,
      dish.id,
      dish.venue_id,
      dish.name,
      dish.venue_name,
      dish.price
    from due u
    cross join lateral (
      select d.id, d.venue_id, d.name, d.venue_name, d.price
      from app_private.mealtime_area_centres() a
      join public.catalog_releases r on r.status = 'active'
      join public.catalog_raw_dish_cards d on d.release_id = r.id
      join public.dishes source on source.id = d.id
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
      cross join lateral (
        select extensions.st_setsrid(extensions.st_makepoint(a.longitude, a.latitude), 4326)::extensions.geography as centre
      ) g
      where a.area_id = any(u.usual_areas)
        and d.price > 0
        and source.price > 0
        and d.price = source.price
        and v.is_open
        and not b.is_closed_today
        and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(source.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, v_local)
        and extensions.st_dwithin(d.listing_location, g.centre, 1500)
        and (
          cardinality(u.dietary_preferences) = 0
          or coalesce(source.dietary_flags, '{}'::text[]) @> u.dietary_preferences
        )
        and (
          p_meal <> 'breakfast'
          or source.meal_slots is null
          or cardinality(source.meal_slots) = 0
          or 'breakfast' = any(source.meal_slots)
        )
      order by
        case
          when u.user_vector is not null and dtv.taste_vector is not null
            then (dtv.taste_vector <=> u.user_vector)
          else 1.0
        end asc,
        d.rating desc,
        d.listing_location operator(extensions.<->) g.centre,
        d.id
      limit 1
    ) dish
  )
  insert into public.notification_jobs (
    user_id, category, change_kind, dedupe_key, title, body, deep_link, dish_id, stall_id
  )
  select
    c.user_id,
    'mealtime',
    'mealtime',
    concat_ws(':', c.user_id, 'mealtime', v_local::date, p_meal),
    c.name,
    concat(c.venue_name, ' · S$', to_char(c.price, 'FM999990.00')),
    concat('https://usehungry.com/dish/', c.id),
    c.id,
    c.venue_id
  from choices c
  on conflict (dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.enqueue_mealtime_notifications(text) from public, anon, authenticated;
grant execute on function public.enqueue_mealtime_notifications(text) to service_role;
