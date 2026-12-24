-- Unit normalization, location radius, confirmed-Halal matches and the scoped unknown count.
begin;

insert into public.catalog_releases (id, status, activated_at, expires_at)
values ('00000000-0000-0231-a000-0000000000d2', 'retired', now(), now() + interval '1 hour');

insert into public.catalog_raw_venue_cards (
  release_id, id, building_id, name, unit_number, verification_status, listing_location
)
values
  ('00000000-0000-0231-a000-0000000000d2', 'search-west', 'search-building-w', 'Jasmine Rice', '#1–07a', 'verified',
   st_setsrid(st_makepoint(103.6974, 1.3376), 4326)::geography),
  ('00000000-0000-0231-a000-0000000000d2', 'search-east', 'search-building-e', 'Jasmine Rice', '#01-07A', 'verified',
   st_setsrid(st_makepoint(103.9400, 1.3550), 4326)::geography);

insert into public.catalog_raw_dish_cards (
  release_id, id, venue_id, building_id, name, venue_name, food_type, price,
  dietary_flags, verification_status, listing_location
)
values
  ('00000000-0000-0231-a000-0000000000d2', 'search-halal', 'search-west', 'search-building-w', 'Curry Laksa', 'Jasmine Rice', 'Laksa', 5.00, array['halal'], 'verified',
   st_setsrid(st_makepoint(103.6974, 1.3376), 4326)::geography),
  ('00000000-0000-0231-a000-0000000000d2', 'search-not-halal', 'search-west', 'search-building-w', 'Fish Laksa', 'Jasmine Rice', 'Laksa', 5.00, array['halal'], 'verified',
   st_setsrid(st_makepoint(103.6974, 1.3376), 4326)::geography),
  ('00000000-0000-0231-a000-0000000000d2', 'search-unknown', 'search-west', 'search-building-w', 'Prawn Laksa', 'Jasmine Rice', 'Laksa', 5.00, array[]::text[], 'verified',
   st_setsrid(st_makepoint(103.6974, 1.3376), 4326)::geography),
  ('00000000-0000-0231-a000-0000000000d2', 'search-too-pricey', 'search-west', 'search-building-w', 'Lobster Laksa', 'Jasmine Rice', 'Laksa', 15.00, array[]::text[], 'verified',
   st_setsrid(st_makepoint(103.6974, 1.3376), 4326)::geography),
  ('00000000-0000-0231-a000-0000000000d2', 'search-too-far', 'search-east', 'search-building-e', 'Prawn Laksa', 'Jasmine Rice', 'Laksa', 5.00, array[]::text[], 'verified',
   st_setsrid(st_makepoint(103.9400, 1.3550), 4326)::geography);

-- A newer explicit status must override a stale tag in the published snapshot.
insert into public.buildings (id, name, building_type, latitude, longitude)
values ('search-building-w', 'Search smoke building', 'hawker_centre', 1.3376, 103.6974);
insert into public.venues (id, building_id, name, floor)
values ('search-west', 'search-building-w', 'Search smoke venue', '1');
insert into public.dishes (id, venue_id, building_id, name, price, dietary_status)
values ('search-not-halal', 'search-west', 'search-building-w', 'Fish Laksa', 5.00,
  '{"flags":{"halal":"no"}}');

select set_config('request.jwt.claim.sub', '00000000-0000-0231-a000-000000000002', true);
set local role authenticated;

do $smoke$
declare
  v_result jsonb;
  v_release constant uuid := '00000000-0000-0231-a000-0000000000d2';
begin
  v_result := public.catalog_raw_dishes_page(
    p_query => 'laksa #01-07a', p_lat => 1.3376, p_lng => 103.6974, p_radius_meters => 1200,
    p_max_price => 6, p_dietary_flags => array['halal'], p_release_id => v_release
  );
  if jsonb_array_length(v_result->'items') <> 1
      or v_result->'items'->0->>'id' is distinct from 'search-halal'
      or (v_result->>'match_count')::integer is distinct from 1
      or (v_result->>'halal_unconfirmed_count')::integer is distinct from 1 then
    raise exception 'Halal search returned the wrong matches or scoped count: %', v_result;
  end if;

  v_result := public.catalog_raw_venues_page(
    p_query => '#01-7a', p_lat => 1.3376, p_lng => 103.6974, p_radius_meters => 1200,
    p_release_id => v_release
  );
  if (v_result->>'match_count')::integer is distinct from 1
      or v_result->'items'->0->>'id' is distinct from 'search-west' then
    raise exception 'Unit lookup returned the wrong venue: %', v_result;
  end if;

  v_result := public.catalog_raw_venues_page(p_query => '#01-8', p_release_id => v_release);
  if (v_result->>'match_count')::integer is distinct from 0 then
    raise exception 'An exact unit lookup returned a different unit: %', v_result;
  end if;
end;
$smoke$;

rollback;
