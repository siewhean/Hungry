-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/guest_launch_zone.sql
-- Detail and discovery reads already expose bounded public projections. Open the
-- three launch-place summaries through the same gateway rate-rule mechanism.
alter function public.get_launch_zone_places() volatile;
grant execute on function public.get_launch_zone_places() to anon;
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_launch_zone_places', 30, 60, 'public launch-zone place summaries');
