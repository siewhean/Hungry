-- Smoke verification for 20261218193000_recommendation_telemetry_and_clusters.sql
\set ON_ERROR_STOP on
do $$
begin
  assert to_regclass('public.user_taste_clusters') is not null, 'user_taste_clusters missing';
  assert to_regclass('public.recommendation_events') is not null, 'recommendation_events missing';
  assert to_regclass('app_private.recommendation_kpi_daily') is not null, 'recommendation_kpi_daily view missing';

  assert exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'record_recommendation_events_batch' and p.provolatile = 'v'
  ), 'record_recommendation_events_batch missing or not volatile';

  assert exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'upsert_user_taste_clusters' and p.provolatile = 'v'
  ), 'upsert_user_taste_clusters missing or not volatile';

  assert not has_function_privilege('anon', 'public.record_recommendation_events_batch(jsonb)', 'execute'),
    'anon must not execute record_recommendation_events_batch';
  assert not has_function_privilege('anon', 'public.upsert_user_taste_clusters(jsonb)', 'execute'),
    'anon must not execute upsert_user_taste_clusters';

  assert exists (
    select 1 from app_private.request_rate_rules where route = 'rpc/record_recommendation_events_batch'
  ), 'rate limit missing for record_recommendation_events_batch';
  assert exists (
    select 1 from app_private.request_rate_rules where route = 'rpc/upsert_user_taste_clusters'
  ), 'rate limit missing for upsert_user_taste_clusters';
end $$;
