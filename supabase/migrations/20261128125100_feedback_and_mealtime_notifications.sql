-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/wave2_feedback_and_mealtime.sql

create table public.user_feedback (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  category text not null check (category in ('bug', 'idea', 'like', 'other')),
  message text not null check (length(message) between 1 and 1000),
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  delivered_at timestamptz,
  primary key (user_id, request_id)
);
alter table public.user_feedback enable row level security;
revoke all on public.user_feedback from public, anon, authenticated;
grant select, update on public.user_feedback to service_role;
create index user_feedback_due_idx on public.user_feedback(next_attempt_at) where delivered_at is null;

insert into app_private.request_rate_rules(route, anon_per_minute, user_per_minute, note)
values ('rpc/submit_user_feedback', 1, 5, 'signed-in first-party Settings feedback');

create or replace function public.submit_user_feedback(p_request_id uuid, p_category text, p_message text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_message text := btrim(p_message);
  v_existing public.user_feedback;
begin
  if v_user is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_request_id is null or p_category is null or p_category not in ('bug', 'idea', 'like', 'other')
     or v_message is null or length(v_message) not between 1 and 1000 then
    raise exception 'invalid feedback' using errcode = '22023';
  end if;

  -- Serialize the per-user daily cap and allow a client's exact retry after an interrupted response.
  perform pg_advisory_xact_lock(hashtextextended('user-feedback:' || v_user::text, 0));
  select * into v_existing from public.user_feedback
  where user_id = v_user and request_id = p_request_id;
  if found then
    if v_existing.category <> p_category or v_existing.message <> v_message then
      raise exception 'feedback request already used' using errcode = '22023';
    end if;
    return 'sent';
  end if;
  if (select count(*) from public.user_feedback
      where user_id = v_user and created_at >= now() - interval '24 hours') >= 5 then
    return 'too_many';
  end if;
  insert into public.user_feedback (user_id, request_id, category, message)
  values (v_user, p_request_id, p_category, v_message);
  return 'sent';
end;
$$;
revoke all on function public.submit_user_feedback(uuid,text,text) from public, anon, authenticated;
grant execute on function public.submit_user_feedback(uuid,text,text) to authenticated;

create or replace function public.claim_user_feedback(p_limit integer default 10)
returns setof public.user_feedback language sql set search_path = '' as $$
  update public.user_feedback f set next_attempt_at = now() + interval '15 minutes'
  where (f.user_id, f.request_id) in (
    select q.user_id, q.request_id from public.user_feedback q
    where q.delivered_at is null and q.next_attempt_at <= now()
    -- Resend retains the idempotency key for 24h. An ambiguous older send is held
    -- for an operator, never resubmitted automatically after that window.
    and q.created_at >= now() - interval '23 hours'
    order by q.next_attempt_at, q.user_id, q.request_id
    limit least(greatest(coalesce(p_limit, 10), 1), 20) for update skip locked
  ) returning f.*;
$$;
revoke all on function public.claim_user_feedback(integer) from public, anon, authenticated;
grant execute on function public.claim_user_feedback(integer) to service_role;

-- Only confirmed structured ranges are used. A date exception wins over weekly hours,
-- including a closure that overrides an overnight range from the previous day.
create or replace function app_private.mealtime_open_at(p_schedule jsonb, p_local timestamp)
returns boolean language sql immutable set search_path = '' as $$
  with days as (
    select p_local::date - i as day, i,
      (array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from p_local::date - i)::int] as weekday
    from generate_series(0, 1) i
  ), ranges as (
    select d.i, special.ranges is not null as is_special,
      coalesce(special.ranges, p_schedule #> array['weekly', d.weekday], '[]'::jsonb) as hours
    from days d
    left join lateral (
      select e->'ranges' as ranges
      from jsonb_array_elements(coalesce(p_schedule->'special', '[]'::jsonb)) e
      where e->>'date' = to_char(d.day, 'YYYY-MM-DD') limit 1
    ) special on true
  )
  select coalesce(bool_or(
    case when r.i = 0 then p_local::time >= (h->>'open')::time
      and ((h->>'close')::time < (h->>'open')::time or p_local::time < (h->>'close')::time)
    else not exists (select 1 from ranges where i = 0 and is_special)
      and (h->>'close')::time < (h->>'open')::time
      and p_local::time < (h->>'close')::time
    end
  ), false)
  from ranges r cross join lateral jsonb_array_elements(r.hours) h;
$$;
revoke all on function app_private.mealtime_open_at(jsonb,timestamp) from public, anon, authenticated;

-- Source: SORTED_SINGAPORE_AREAS. The nudge uses the same named-area centres
-- as onboarding. Locations within 1.5 km are candidates, with the closest first.
create or replace function app_private.mealtime_area_centres()
returns table(area_id text, latitude double precision, longitude double precision)
language sql immutable set search_path = '' as $$
  values
    ('ang-mo-kio', 1.3691::double precision, 103.8454::double precision),
    ('bedok', 1.3236::double precision, 103.9273::double precision),
    ('bishan', 1.3509::double precision, 103.835::double precision),
    ('boon-lay', 1.3387::double precision, 103.7055::double precision),
    ('bukit-batok', 1.349::double precision, 103.7495::double precision),
    ('bukit-merah', 1.2823::double precision, 103.8229::double precision),
    ('bukit-panjang', 1.3801::double precision, 103.7613::double precision),
    ('bukit-timah', 1.3294::double precision, 103.8021::double precision),
    ('central-area', 1.2808::double precision, 103.8515::double precision),
    ('choa-chu-kang', 1.3844::double precision, 103.7479::double precision),
    ('changi', 1.3566::double precision, 103.9897::double precision),
    ('chinatown', 1.2836::double precision, 103.8436::double precision),
    ('clementi', 1.3151::double precision, 103.7652::double precision),
    ('geylang', 1.3182::double precision, 103.8871::double precision),
    ('hougang', 1.3712::double precision, 103.8922::double precision),
    ('jalan-besar', 1.3078::double precision, 103.8559::double precision),
    ('jurong-east', 1.3331::double precision, 103.7437::double precision),
    ('jurong-west', 1.3404::double precision, 103.7066::double precision),
    ('kallang', 1.3114::double precision, 103.871::double precision),
    ('lim-chu-kang', 1.4233::double precision, 103.7102::double precision),
    ('mandai', 1.4406::double precision, 103.81::double precision),
    ('marine-parade', 1.3023::double precision, 103.9019::double precision),
    ('novena', 1.3194::double precision, 103.8431::double precision),
    ('orchard', 1.3048::double precision, 103.8318::double precision),
    ('outram', 1.2812::double precision, 103.8386::double precision),
    ('pasir-ris', 1.373::double precision, 103.9493::double precision),
    ('paya-lebar', 1.3147::double precision, 103.8931::double precision),
    ('pioneer', 1.3376::double precision, 103.6974::double precision),
    ('potong-pasir', 1.3344::double precision, 103.8591::double precision),
    ('punggol', 1.3984::double precision, 103.9072::double precision),
    ('queenstown', 1.2942::double precision, 103.7861::double precision),
    ('rochor', 1.3047::double precision, 103.8519::double precision),
    ('seletar', 1.4149::double precision, 103.8778::double precision),
    ('serangoon', 1.3508::double precision, 103.8723::double precision),
    ('sembawang', 1.4491::double precision, 103.8185::double precision),
    ('sengkang', 1.3868::double precision, 103.8935::double precision),
    ('sentosa', 1.2494::double precision, 103.8303::double precision),
    ('sungei-road', 1.319::double precision, 103.8637::double precision),
    ('tampines', 1.3526::double precision, 103.9448::double precision),
    ('tanglin', 1.3039::double precision, 103.8168::double precision),
    ('tengah', 1.368::double precision, 103.728::double precision),
    ('toa-payoh', 1.3343::double precision, 103.8563::double precision),
    ('woodlands', 1.4389::double precision, 103.7861::double precision),
    ('yishun', 1.4294::double precision, 103.8393::double precision);
$$;
revoke all on function app_private.mealtime_area_centres() from public, anon, authenticated;

create or replace function public.enqueue_mealtime_notifications(p_meal text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_local timestamp := now() at time zone 'Asia/Singapore';
  v_count integer;
begin
  if p_meal not in ('breakfast', 'lunch', 'dinner', 'supper') then
    raise exception 'invalid mealtime' using errcode = '22023';
  end if;
  with due as materialized (
    select up.id, up.usual_areas
    from public.user_profiles up
    join public.notification_preferences np on np.user_id = up.id
      and np.push_enabled and np.mealtime_suggestions
    where case when (up.meal_times->>p_meal) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      then (up.meal_times->>p_meal)::time between
        greatest(date_trunc('day', v_local), v_local - interval '10 minutes')::time and v_local::time
      else false end
      and cardinality(up.usual_areas) > 0
      and exists(select 1 from public.user_push_tokens t where t.user_id = up.id)
      and not exists (select 1 from public.user_activity_days ad
        where ad.user_id = up.id and ad.activity_date = v_local::date)
      and not exists (select 1 from public.notification_jobs j
        where j.dedupe_key = concat_ws(':',up.id,'mealtime',v_local::date,p_meal))
  ), choices as (
    select u.id as user_id, dish.id, dish.venue_id, dish.name, dish.venue_name, dish.price
    from due u
    cross join lateral (
      select d.id, d.venue_id, d.name, d.venue_name, d.price
      from app_private.mealtime_area_centres() a
      join public.catalog_releases r on r.status = 'active'
      join public.catalog_raw_dish_cards d on d.release_id = r.id
      join public.dishes source on source.id = d.id
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      cross join lateral (select extensions.st_setsrid(extensions.st_makepoint(a.longitude,a.latitude),4326)::extensions.geography as centre) g
      where a.area_id = any(u.usual_areas)
        and d.price > 0 and source.price > 0 and d.price = source.price
        and v.is_open and not b.is_closed_today and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(source.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, v_local)
        and extensions.st_dwithin(d.listing_location, g.centre, 1500)
      order by d.listing_location operator(extensions.<->) g.centre, d.rating desc, d.id
      limit 1
    ) dish
  )
  insert into public.notification_jobs(user_id,category,change_kind,dedupe_key,title,body,deep_link,dish_id,stall_id)
  select c.user_id, 'mealtime', 'mealtime', concat_ws(':', c.user_id,'mealtime',v_local::date,p_meal),
    c.name, concat(c.venue_name, ' · S$', to_char(c.price,'FM999990.00')),
    concat('https://usehungry.com/dish/',c.id), c.id,c.venue_id from choices c
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.enqueue_mealtime_notifications(text) from public, anon, authenticated;
grant execute on function public.enqueue_mealtime_notifications(text) to service_role;

-- Existing worker invocation runs every ten minutes.
create or replace function public.invoke_notification_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_token text; v_meal text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name='notification_worker_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name='notification_worker_token';
  if v_url is null or v_token is null then return; end if;
  foreach v_meal in array array['breakfast','lunch','dinner','supper'] loop
    perform public.enqueue_mealtime_notifications(v_meal);
  end loop;
  if not exists(select 1 from public.notification_jobs where status in ('pending','sending'))
    and not exists(select 1 from public.notification_receipts where status='pending' and next_check_at<=now())
    and not exists(select 1 from public.user_feedback where delivered_at is null
      and next_attempt_at <= now() and created_at >= now() - interval '23 hours') then return; end if;
  perform net.http_post(url:=v_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v_token),body:=jsonb_build_object('limit',100));
end;
$$;
revoke all on function public.invoke_notification_worker() from public, anon, authenticated;

create or replace function public.prepare_notification_dispatch(p_candidates jsonb)
returns table(job_id uuid, token text, token_updated_at timestamptz)
language sql volatile security definer set search_path = '' as $$
  with candidates as materialized (
    select * from jsonb_to_recordset(p_candidates)
      as c(job_id uuid, locked_at timestamptz, token text, token_updated_at timestamptz)
  ), authorized as materialized (
    select c.*
    from candidates c
    join public.notification_jobs j on j.id = c.job_id and j.locked_at = c.locked_at
      and j.status in ('sending', 'delivery_unknown')
    join public.notification_preferences p on p.user_id = j.user_id and p.push_enabled
    join public.user_push_tokens t on t.user_id = j.user_id
      and t.token = c.token and t.updated_at = c.token_updated_at
    where j.category <> 'mealtime' or (p.mealtime_suggestions and exists (
      select 1 from public.dishes d
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      where d.id = j.dish_id and d.price > 0 and v.is_open and not b.is_closed_today
        and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(d.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, now() at time zone 'Asia/Singapore')
        and j.created_at >= now() - interval '20 minutes'
        and exists (
          select 1 from public.catalog_raw_dish_cards dc
          join public.catalog_releases r on r.id = dc.release_id and r.status = 'active'
          where dc.id = d.id and dc.price = d.price
            and j.body = concat(dc.venue_name, ' · S$', to_char(d.price,'FM999990.00'))
        )
    ))
  ), checkpoint as (
    update public.notification_jobs j
    set status = 'delivery_unknown', sent_at = coalesce(j.sent_at, now()),
      skip_reason = 'transport_unconfirmed'
    where status = 'sending' and exists(
      select 1 from authorized a where a.job_id = j.id and a.locked_at = j.locked_at
    )
    returning j.id
  )
  select a.job_id, a.token, a.token_updated_at from authorized a
  where exists (select 1 from checkpoint x where x.id = a.job_id)
    or exists (select 1 from public.notification_jobs j
      where j.id = a.job_id and j.locked_at = a.locked_at and j.status = 'delivery_unknown');
$$;
