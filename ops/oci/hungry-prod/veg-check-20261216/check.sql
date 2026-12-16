-- Read only: how long the Vegetarian dish list takes near Pioneer MRT, as the newest signed-in user.
\timing on
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users order by last_sign_in_at desc nulls last limit 1), 'role', 'authenticated')::text, true) is not null as claims_set;
set local role authenticated;
select jsonb_array_length(coalesce(x->'items', '[]'::jsonb)) as dishes, left(x->'items'->0->>'name', 40) as first_dish
from (select public.catalog_raw_dishes_page(p_lat => 1.3376, p_lng => 103.6973, p_radius_meters => 3000,
        p_dietary_flags => array['vegetarian'], p_sort => 'nearby', p_limit => 48) as x) s;
select jsonb_array_length(coalesce(x->'items', '[]'::jsonb)) as dishes_no_filter
from (select public.catalog_raw_dishes_page(p_lat => 1.3376, p_lng => 103.6973, p_radius_meters => 3000,
        p_sort => 'nearby', p_limit => 48) as x) s;
rollback;
