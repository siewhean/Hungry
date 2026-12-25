-- Read only: prints the query plan of the slow Vegetarian dish list (auto_explain, this session only).
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users order by last_sign_in_at desc nulls last limit 1), 'role', 'authenticated')::text, true) is not null as claims_set;
load 'auto_explain';
set local auto_explain.log_min_duration = 200;
set local auto_explain.log_analyze = on;
set local auto_explain.log_nested_statements = on;
set local auto_explain.log_level = notice;
set local auto_explain.log_format = text;
set local role authenticated;
select jsonb_array_length(coalesce(x->'items', '[]'::jsonb)) as dishes
from (select public.catalog_raw_dishes_page(p_lat => 1.3376, p_lng => 103.6973, p_radius_meters => 3000,
        p_dietary_flags => array['vegetarian'], p_sort => 'nearby', p_limit => 48) as x) s;
rollback;
