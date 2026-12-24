-- smoke: supabase/smoke/recommendation_telemetry_and_clusters.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; to be applied to the live Oracle database by hand with the owner's go-ahead.
-- Rollback: supabase/rollbacks/20261218193000_recommendation_telemetry_and_clusters.down.sql
-- Phase 3: Multi-interest taste clusters, recommendation funnel telemetry, batched RPC,
-- PDPA export inclusion, and daily personalization KPI scorecard view.

-- 1. Multi-interest taste clusters (max 4 per user).
create table if not exists public.user_taste_clusters (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  cluster_index smallint not null check (cluster_index between 0 and 3),
  sweet numeric(4, 2) not null default 5 check (sweet between 0 and 10),
  spicy numeric(4, 2) not null default 5 check (spicy between 0 and 10),
  sour numeric(4, 2) not null default 5 check (sour between 0 and 10),
  salty numeric(4, 2) not null default 5 check (salty between 0 and 10),
  rich numeric(4, 2) not null default 5 check (rich between 0 and 10),
  aromatic numeric(4, 2) not null default 5 check (aromatic between 0 and 10),
  vector extensions.vector(6),
  weight numeric(6, 2) not null default 1 check (weight >= 0),
  sample_count integer not null default 1 check (sample_count >= 1),
  meal_slot text check (meal_slot is null or meal_slot in ('breakfast', 'lunch', 'afternoon', 'dinner', 'supper')),
  updated_at timestamptz not null default now(),
  primary key (user_id, cluster_index)
);

alter table public.user_taste_clusters enable row level security;
revoke all on public.user_taste_clusters from anon, authenticated;
grant select, delete on public.user_taste_clusters to authenticated;

drop policy if exists user_taste_clusters_select_own on public.user_taste_clusters;
create policy user_taste_clusters_select_own on public.user_taste_clusters
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_taste_clusters_delete_own on public.user_taste_clusters;
create policy user_taste_clusters_delete_own on public.user_taste_clusters
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Recommendation funnel telemetry events (impressions, dwells, quick bounces, conversions, skips).
create table if not exists public.recommendation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  slate_id text,
  surface text not null check (surface in ('home', 'see_more', 'search', 'decide', 'dish_detail')),
  ranking_version text not null default 'v3-multi-interest',
  dish_id text not null,
  position integer check (position is null or position >= 0),
  event_type text not null check (event_type in (
    'impression',
    'card_open',
    'dwell_light',
    'dwell_deep',
    'quick_bounce',
    'photo_zoom',
    'directions_tap',
    'map_open',
    'save',
    'mark_tried',
    'share',
    'review_submitted',
    'not_today',
    'not_for_me',
    'repeated_skip_3x'
  )),
  dwell_ms integer check (dwell_ms is null or dwell_ms >= 0),
  taste_score numeric(5, 2),
  taste_confidence_tier text check (taste_confidence_tier is null or taste_confidence_tier in ('verified', 'baseline', 'untagged')),
  created_at timestamptz not null default now()
);

create index if not exists recommendation_events_user_created_idx
  on public.recommendation_events (user_id, created_at desc);
create index if not exists recommendation_events_slate_dish_idx
  on public.recommendation_events (slate_id, dish_id)
  where slate_id is not null;

alter table public.recommendation_events enable row level security;
revoke all on public.recommendation_events from anon, authenticated;
grant select, delete on public.recommendation_events to authenticated;

drop policy if exists recommendation_events_select_own on public.recommendation_events;
create policy recommendation_events_select_own on public.recommendation_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists recommendation_events_delete_own on public.recommendation_events;
create policy recommendation_events_delete_own on public.recommendation_events
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Atomic batched telemetry ingest RPC (authenticated only, capped at 50 events).
create or replace function public.record_recommendation_events_batch(
  p_events jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_inserted integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'p_events must be a jsonb array' using errcode = '22023';
  end if;

  with parsed as (
    select
      nullif(trim(e->>'slate_id'), '') as slate_id,
      case
        when e->>'surface' in ('home', 'see_more', 'search', 'decide', 'dish_detail') then e->>'surface'
        else 'home'
      end as surface,
      coalesce(nullif(trim(e->>'ranking_version'), ''), 'v3-multi-interest') as ranking_version,
      nullif(trim(e->>'dish_id'), '') as dish_id,
      case
        when (e->>'position') ~ '^\d+$' then (e->>'position')::integer
        else null
      end as position,
      e->>'event_type' as event_type,
      case
        when (e->>'dwell_ms') ~ '^\d+$' then (e->>'dwell_ms')::integer
        else null
      end as dwell_ms,
      case
        when (e->>'taste_score') ~ '^-?\d+(\.\d+)?$' then (e->>'taste_score')::numeric(5, 2)
        else null
      end as taste_score,
      case
        when e->>'taste_confidence_tier' in ('verified', 'baseline', 'untagged') then e->>'taste_confidence_tier'
        else null
      end as taste_confidence_tier,
      coalesce((e->>'created_at')::timestamptz, now()) as created_at
    from jsonb_array_elements(p_events) as e
    limit 50
  ),
  valid as (
    select *
    from parsed
    where dish_id is not null
      and event_type in (
        'impression', 'card_open', 'dwell_light', 'dwell_deep', 'quick_bounce',
        'photo_zoom', 'directions_tap', 'map_open', 'save', 'mark_tried',
        'share', 'review_submitted', 'not_today', 'not_for_me', 'repeated_skip_3x'
      )
  )
  insert into public.recommendation_events (
    user_id, slate_id, surface, ranking_version, dish_id, position,
    event_type, dwell_ms, taste_score, taste_confidence_tier, created_at
  )
  select
    v_uid, slate_id, surface, ranking_version, dish_id, position,
    event_type, dwell_ms, taste_score, taste_confidence_tier, created_at
  from valid;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.record_recommendation_events_batch(jsonb) from public, anon;
grant execute on function public.record_recommendation_events_batch(jsonb) to authenticated;

-- 4. Atomic multi-interest cluster upsert RPC (authenticated only, max 4 clusters).
create or replace function public.upsert_user_taste_clusters(
  p_clusters jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_clusters is null or jsonb_typeof(p_clusters) <> 'array' then
    raise exception 'p_clusters must be a jsonb array' using errcode = '22023';
  end if;

  delete from public.user_taste_clusters where user_id = v_uid;

  with parsed as (
    select
      (row_number() over () - 1)::smallint as cluster_index,
      round(least(10, greatest(0, coalesce((c->>'sweet')::numeric, 5))), 2) as sweet,
      round(least(10, greatest(0, coalesce((c->>'spicy')::numeric, 5))), 2) as spicy,
      round(least(10, greatest(0, coalesce((c->>'sour')::numeric, 5))), 2) as sour,
      round(least(10, greatest(0, coalesce((c->>'salty')::numeric, 5))), 2) as salty,
      round(least(10, greatest(0, coalesce((c->>'rich')::numeric, 5))), 2) as rich,
      round(least(10, greatest(0, coalesce((c->>'aromatic')::numeric, 5))), 2) as aromatic,
      greatest(0, coalesce((c->>'weight')::numeric, 1))::numeric(6, 2) as weight,
      greatest(1, coalesce((c->>'sample_count')::integer, 1)) as sample_count,
      case
        when c->>'meal_slot' in ('breakfast', 'lunch', 'afternoon', 'dinner', 'supper') then c->>'meal_slot'
        else null
      end as meal_slot
    from jsonb_array_elements(p_clusters) as c
    limit 4
  )
  insert into public.user_taste_clusters (
    user_id, cluster_index, sweet, spicy, sour, salty, rich, aromatic, vector,
    weight, sample_count, meal_slot, updated_at
  )
  select
    v_uid, cluster_index, sweet, spicy, sour, salty, rich, aromatic,
    array[sweet::double precision, spicy::double precision, sour::double precision,
          salty::double precision, rich::double precision, aromatic::double precision]::extensions.vector(6),
    weight, sample_count, meal_slot, now()
  from parsed;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.upsert_user_taste_clusters(jsonb) from public, anon;
grant execute on function public.upsert_user_taste_clusters(jsonb) to authenticated;

-- 5. Rate limit rules for telemetry & cluster RPCs.
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/record_recommendation_events_batch', null, 60, 'batched implicit recommendation telemetry'),
  ('rpc/upsert_user_taste_clusters', null, 30, 'sync multi-interest taste clusters')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- 6. Include tasteClusters & recommendationEvents in PDPA export_my_data.
do $patch_export$
declare
  v_def text := pg_get_functiondef('app_private.export_my_data()'::regprocedure);
  v_anchor text := E'  );\n\n  return jsonb_build_object(';
  v_replacement text := $b$  ) || jsonb_build_object(
    'tasteClusters',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.cluster_index)
        from public.user_taste_clusters t where t.user_id = v_user), '[]'::jsonb),
    'recommendationEvents',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at)
        from public.recommendation_events t where t.user_id = v_user), '[]'::jsonb)
  );

  return jsonb_build_object($b$;
begin
  if strpos(v_def, '''tasteClusters''') > 0 then
    raise notice 'export_my_data already includes tasteClusters';
    return;
  end if;
  if strpos(v_def, v_anchor) = 0 then
    raise exception 'export_my_data anchor not found';
  end if;
  execute replace(v_def, v_anchor, v_replacement);
end;
$patch_export$;

-- 7. Daily Personalization KPI Scorecard view (private ops/analytics only).
create or replace view app_private.recommendation_kpi_daily as
select
  date_trunc('day', created_at)::date as day,
  surface,
  ranking_version,
  coalesce(taste_confidence_tier, 'unknown') as taste_confidence_tier,
  count(*) filter (where event_type = 'impression') as impressions,
  count(*) filter (where event_type = 'impression' and position < 6) as top6_impressions,
  count(*) filter (where event_type = 'card_open' and position < 6) as top6_opens,
  round(
    (count(*) filter (where event_type = 'card_open' and position < 6))::numeric
    / nullif(count(*) filter (where event_type = 'impression' and position < 6), 0),
    4
  ) as ctr_at_6,
  count(*) filter (where event_type in ('directions_tap', 'map_open', 'save', 'mark_tried', 'share', 'review_submitted')) as high_intent_conversions,
  round(
    (count(*) filter (where event_type in ('directions_tap', 'map_open', 'save', 'mark_tried', 'share', 'review_submitted')))::numeric
    / nullif(count(*) filter (where event_type = 'impression'), 0),
    4
  ) as high_intent_conversion_rate,
  round(
    (count(*) filter (where event_type = 'quick_bounce'))::numeric
    / nullif(count(*) filter (where event_type in ('quick_bounce', 'dwell_light', 'dwell_deep')), 0),
    4
  ) as quick_bounce_rate,
  round(
    (count(*) filter (where event_type in ('not_for_me', 'not_today')))::numeric
    / nullif(count(*) filter (where event_type = 'impression'), 0),
    4
  ) as negative_feedback_rate,
  count(distinct dish_id) filter (where event_type = 'impression') as unique_dishes_served
from public.recommendation_events
group by 1, 2, 3, 4;

revoke all on app_private.recommendation_kpi_daily from public, anon, authenticated;

notify pgrst, 'reload schema';
