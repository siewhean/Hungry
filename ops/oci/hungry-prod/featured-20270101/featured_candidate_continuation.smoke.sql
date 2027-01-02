-- Read-only checks. The isolated fixture covers synthetic rejection windows.
do $$
declare
  rpc regprocedure := 'public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure;
  first_ids text[];
begin
  if not has_function_privilege('authenticated', rpc, 'EXECUTE')
    or not has_function_privilege('anon', rpc, 'EXECUTE')
    or not has_function_privilege('service_role', rpc, 'EXECUTE') then
    raise exception 'Missing Featured RPC execution grant';
  end if;

  select array_agg(distinct f.venue_id) into first_ids
  from public.get_featured_stalls_nearby_v1(1.337, 103.697, 3000, '{}', 3, 5) f;
  if cardinality(first_ids) > 3 then
    raise exception 'Featured exceeded the requested venue count';
  end if;
  if exists (
    select f.venue_id
    from public.get_featured_stalls_nearby_v1(1.337, 103.697, 3000, '{}', 3, 5, first_ids) f
    group by f.venue_id
    having f.venue_id = any(first_ids) or min(f.stall_photo_count) < 5
      or count(distinct f.dish_id) <> 5 or max(f.distance_meters) > 3000
  ) then
    raise exception 'Featured exclusion, photo count or radius regression';
  end if;
end;
$$;
