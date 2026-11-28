begin;
select set_config('request.jwt.claim.role', 'anon', true);
set local role anon;
do $$
declare
  places jsonb := public.get_launch_zone_places();
begin
  if jsonb_typeof(places) <> 'array' or jsonb_array_length(places) > 3 then
    raise exception 'Guest launch-zone places exceeded its public projection';
  end if;
  if has_table_privilege('public.catalog_raw_venue_cards', 'select') then
    raise exception 'Guest must not have direct access to raw catalogue cards';
  end if;
end;
$$;
rollback;
