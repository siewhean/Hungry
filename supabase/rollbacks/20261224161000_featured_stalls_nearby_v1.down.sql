-- expect-row-loss: app_private.request_rate_rules
-- down-loses-data: removes the get_featured_stalls_nearby_v1 rate-limit rule and function
drop function if exists public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer
);
delete from app_private.request_rate_rules where route = 'rpc/get_featured_stalls_nearby_v1';
