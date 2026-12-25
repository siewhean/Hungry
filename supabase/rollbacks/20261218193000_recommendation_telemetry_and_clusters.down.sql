-- down-loses-data: drops telemetry & taste cluster tables added by 20261218193000; no pre-existing tables are modified.
-- Rollback for 20261218193000_recommendation_telemetry_and_clusters.sql

drop view if exists app_private.recommendation_kpi_daily;
drop function if exists public.upsert_user_taste_clusters(jsonb);
drop function if exists public.record_recommendation_events_batch(jsonb);
drop table if exists public.recommendation_events;
drop table if exists public.user_taste_clusters;

delete from app_private.request_rate_rules
where route in ('rpc/record_recommendation_events_batch', 'rpc/upsert_user_taste_clusters');

notify pgrst, 'reload schema';
