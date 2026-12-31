-- Smoke for 20261224150000_top_picks_nearby_v1.sql
\set ON_ERROR_STOP on
do $$
begin
  assert exists (
    select 1 from app_private.request_rate_rules where route = 'rpc/get_top_picks_nearby_v1'
  ), 'rate rule for rpc/get_top_picks_nearby_v1 must exist';
end $$;

begin;
set local role anon;
select count(*) >= 0 as ok
from public.get_top_picks_nearby_v1(
  1.3376,
  103.6973,
  1000,
  'lunch',
  '{}'::text[],
  null,
  '{}'::text[],
  3,
  36
);
rollback;
