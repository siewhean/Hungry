-- Runs inside a transaction and rolls back all fixtures.
begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-ref-place', 'Smoke Ref Place', 'hawker_centre', 1.2803, 103.8448);

insert into public.venues (
  id, building_id, name, floor, unit_number,
  logo_url, image_url, media_approved_for_display, media_rights_status,
  google_rating, google_review_count
)
values
  ('smoke-ref-target', 'smoke-ref-place', 'Smoke Ref Target', '1', '#01-01', null, null, false, 'unverified', null, null),
  (
    'smoke-ref-covered', 'smoke-ref-place', 'Smoke Ref Covered', '1', '#01-02',
    'https://cdn.example.com/logos/covered.png',
    'https://cdn.example.com/photos/covered.jpg',
    true, 'merchant_owned',
    4.1, 15
  ),
  (
    'smoke-ref-neighbor', 'smoke-ref-place', 'Smoke Ref Neighbor', '1', '#01-03',
    'https://cdn.example.com/logos/neighbor.png',
    'https://cdn.example.com/photos/unapproved.jpg',
    false, 'unverified',
    4.3, 80
  ),
  (
    'smoke-ref-hidden', 'smoke-ref-place', 'Smoke Ref Hidden', '1', '#01-04',
    'https://cdn.example.com/logos/hidden.png', null, false, 'unverified', 4.9, 100
  );

insert into app_private.catalog_excluded_venues (venue_id, reason)
values ('smoke-ref-hidden', 'manual');

insert into public.dishes (
  id, venue_id, building_id, name,
  menu_approved_for_display, menu_rights_status,
  rating_avg, review_count
)
values (
  'smoke-ref-dish', 'smoke-ref-covered', 'smoke-ref-place', 'Smoke Ref Dish',
  true, 'merchant_owned',
  4.6, 12
);

set local role anon;

do $$
declare
  detail record;
  covered_neighbor jsonb;
  bare_neighbor jsonb;
begin
  select * into detail from public.get_stall_refinements('smoke-ref-target');

  if jsonb_array_length(detail.start_here) <> 1
    or detail.start_here->0->>'id' is distinct from 'smoke-ref-covered'
    or detail.start_here->0->>'logo_url' is distinct from 'https://cdn.example.com/logos/covered.png'
    or detail.start_here->0->>'image_url' is distinct from 'https://cdn.example.com/photos/covered.jpg'
    or (detail.start_here->0->>'rating')::numeric is distinct from 4.6
    or (detail.start_here->0->>'review_count')::integer is distinct from 12
  then
    raise exception 'Expected start_here to include logo_url, approved image_url, and dish rating 4.6';
  end if;

  if jsonb_array_length(detail.neighbors) <> 2 then
    raise exception 'Expected exactly 2 public neighbors, got %', jsonb_array_length(detail.neighbors);
  end if;

  select item into covered_neighbor
  from jsonb_array_elements(detail.neighbors) item
  where item->>'id' = 'smoke-ref-covered';

  select item into bare_neighbor
  from jsonb_array_elements(detail.neighbors) item
  where item->>'id' = 'smoke-ref-neighbor';

  if covered_neighbor->>'logo_url' is distinct from 'https://cdn.example.com/logos/covered.png'
    or (covered_neighbor->>'rating')::numeric is distinct from 4.6
  then
    raise exception 'Expected covered neighbor to include logo_url and rating 4.6';
  end if;

  if bare_neighbor->>'logo_url' is distinct from 'https://cdn.example.com/logos/neighbor.png'
    or bare_neighbor->>'image_url' is not null
    or (bare_neighbor->>'rating')::numeric is distinct from 4.3
    or (bare_neighbor->>'review_count')::integer is distinct from 80
  then
    raise exception 'Expected unapproved neighbor image scrubbed, logo_url kept, and google_rating 4.3 used';
  end if;
end
$$;

rollback;
