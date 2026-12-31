-- Smoke check for 20261224161000_featured_stalls_nearby_v1.sql
\set ON_ERROR_STOP on
do $$
declare
  v_ai_count integer;
  v_min_photos integer;
begin
  assert exists (
    select 1 from app_private.request_rate_rules where route = 'rpc/get_featured_stalls_nearby_v1'
  ), 'rate rule for rpc/get_featured_stalls_nearby_v1 must exist';

  select
    count(*) filter (where media_rights_status = 'ai_illustrative'),
    coalesce(min(stall_photo_count), 5)
  into v_ai_count, v_min_photos
  from public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, '{}'::text[], 8, 12);

  if v_ai_count > 0 then
    raise exception 'featured_stalls_nearby_v1 smoke failed: returned % ai_illustrative rows', v_ai_count;
  end if;
  if v_min_photos < 5 then
    raise exception 'featured_stalls_nearby_v1 smoke failed: returned stall with only % photos', v_min_photos;
  end if;
end $$;

begin;
set local role anon;
select count(*) >= 0 as ok
from public.get_featured_stalls_nearby_v1(
  1.3376,
  103.6973,
  3000,
  '{}'::text[],
  8,
  12
);
rollback;
