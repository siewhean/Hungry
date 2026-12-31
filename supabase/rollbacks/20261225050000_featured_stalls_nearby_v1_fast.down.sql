-- down-loses-data: restores previous get_featured_stalls_nearby_v1 definition from 20261224161000
drop function if exists public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer
);
