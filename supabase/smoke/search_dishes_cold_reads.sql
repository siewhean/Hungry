-- Plain-text search keeps its candidates after the stall tag arm and near-match name read changed. Fixtures are rolled back.
-- Queries use rare words only, so this stays fast on a catalog with 100k dishes.
begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-scr-building', 'Smoke SCR Building', 'hawker_centre', 1.2803, 103.8448);

insert into public.venues (id, building_id, name, floor, operating_hours, cuisine_tags)
values
  ('smoke-scr-v1', 'smoke-scr-building', 'Smoke SCR Stall One', '1', '09:00-17:00', '{}'::text[]),
  ('smoke-scr-v2', 'smoke-scr-building', 'Smoke SCR Stall Two', '1', '09:00-17:00', array['smokescrvtag']);

insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status, food_type, taste_tags, cuisine_tags
)
values
  ('smoke-scr-name-1', 'smoke-scr-v1', 'smoke-scr-building', 'Smoke SCR Qvortexz Wok', 5, 4, 1, 0, '{}', true, 'merchant_owned', null, '{}', '{}'),
  ('smoke-scr-near-1', 'smoke-scr-v1', 'smoke-scr-building', 'Smoke SCR Qvortexz Wak', 5, 4, 1, 0, '{}', true, 'merchant_owned', null, '{}', '{}'),
  ('smoke-scr-hidden-1', 'smoke-scr-v1', 'smoke-scr-building', 'Smoke SCR Qvortexz Wok Hidden', 5, 4, 1, 0, '{}', false, 'unverified', null, '{}', '{}'),
  ('smoke-scr-tag-1', 'smoke-scr-v1', 'smoke-scr-building', 'Smoke SCR Plain One', 5, 3, 1, 0, '{}', true, 'merchant_owned', null, array['smokescrtag'], '{}'),
  ('smoke-scr-food-1', 'smoke-scr-v1', 'smoke-scr-building', 'Smoke SCR Plain Two', 5, 3, 1, 0, '{}', true, 'merchant_owned', 'smokescrfood', '{}', '{}'),
  ('smoke-scr-cuis-1', 'smoke-scr-v1', 'smoke-scr-building', 'Smoke SCR Plain Three', 5, 3, 1, 0, '{}', true, 'merchant_owned', null, '{}', array['smokescrcuis']),
  ('smoke-scr-vhidden-1', 'smoke-scr-v2', 'smoke-scr-building', 'Smoke SCR Stall Hidden', 5, 5, 1, 0, '{}', false, 'unverified', null, '{}', '{}');

-- 260 displayable dishes at the stall tagged smokescrvtag, rated 1.01 to 3.60. A search for the
-- tag keeps the best 250 and a page of 50 must be the best 50 (i = 211..260); the unlisted
-- dish rated 5 must never appear.
insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status
)
select
  'smoke-scr-bulk-' || lpad(i::text, 3, '0'), 'smoke-scr-v2', 'smoke-scr-building',
  'Smoke SCR Bulkwok Dish ' || i, 5, 1 + i / 100.0, 1, 0, '{}', true, 'merchant_owned'
from generate_series(1, 260) i;

do $$
declare
  v_body text := (select prosrc from pg_proc where oid = 'public.search_dishes(text,double precision,double precision,integer,text[],integer,
    double precision,text,text,text,text[],numeric,boolean,text[],text[])'::regprocedure);
  v_fn regprocedure;
begin
  if strpos(v_body, 'app_private.search_dish_tag_rows(params.query)') = 0
    or strpos(v_body, 'search_dish_tag_ids') > 0
    or strpos(v_body, 'app_private.search_dish_name_ilike_rows(params.query)') = 0
  then
    raise exception 'search_dishes must read the tag arm through search_dish_tag_rows';
  end if;

  if to_regprocedure('app_private.search_dish_tag_ids(text)') is not null then
    raise exception 'search_dish_tag_ids is replaced by search_dish_tag_rows and must be gone';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'idx_dishes_name_gist_trgm'
      and indexdef ilike '%using gist%' and indexdef like '%gist_trgm_ops%'
  ) then
    raise exception 'The GiST trigram index on dish names must exist';
  end if;

  if strpos((select prosrc from pg_proc where oid = 'app_private.search_dish_name_fuzzy_rows(text)'::regprocedure),
        '(d.name || '''') % q') = 0
    or strpos((select prosrc from pg_proc where oid = 'app_private.search_dish_name_close_rows(text)'::regprocedure),
        '(d.name || '''') % q') = 0
  then
    raise exception 'The near-match name reads must use the GiST index expression';
  end if;

  foreach v_fn in array array[
    'app_private.search_dish_name_ilike_rows(text)'::regprocedure,
    'app_private.search_dish_name_fuzzy_rows(text)'::regprocedure,
    'app_private.search_dish_name_close_rows(text)'::regprocedure,
    'app_private.search_dish_tag_rows(text)'::regprocedure
  ] loop
    if exists (select 1 from pg_proc where oid = v_fn and prosecdef)
      or not has_function_privilege('anon', v_fn, 'EXECUTE')
      or not has_function_privilege('authenticated', v_fn, 'EXECUTE')
    then
      raise exception 'Search helper must run as the caller and be callable by anon and signed-in users: %', v_fn;
    end if;
  end loop;
end;
$$;

set local role anon;

do $$
declare
  v_ids text[];
begin
  -- Substring match ranks first, a near-miss spelling still appears, a hidden dish never does.
  select array_agg(r.dish_id order by r.ord) into v_ids
  from (
    select dish_id, row_number() over () as ord
    from public.search_dishes(p_query => 'Smoke SCR Qvortexz Wok', p_limit => 50)
  ) r;
  if v_ids is null
    or not ('smoke-scr-name-1' = any(v_ids))
    or not ('smoke-scr-near-1' = any(v_ids))
    or 'smoke-scr-hidden-1' = any(v_ids)
    or array_position(v_ids, 'smoke-scr-name-1') > array_position(v_ids, 'smoke-scr-near-1')
  then
    raise exception 'Name search must rank the substring match first, keep the near miss and hide hidden dishes: %', v_ids;
  end if;

  -- Dish tags and food type.
  if not exists (select 1 from public.search_dishes(p_query => 'smokescrtag', p_limit => 50) where dish_id = 'smoke-scr-tag-1')
    or not exists (select 1 from public.search_dishes(p_query => 'smokescrfood', p_limit => 50) where dish_id = 'smoke-scr-food-1')
    or not exists (select 1 from public.search_dishes(p_query => 'smokescrcuis', p_limit => 50) where dish_id = 'smoke-scr-cuis-1')
  then
    raise exception 'Tag and food type searches must find their dishes';
  end if;

  -- A stall cuisine tag: the best-rated displayable dishes of that stall, never the unlisted one.
  select array_agg(dish_id order by dish_id) into v_ids
  from public.search_dishes(p_query => 'smokescrvtag', p_limit => 50);
  if v_ids is distinct from (
    select array_agg('smoke-scr-bulk-' || lpad(i::text, 3, '0') order by 'smoke-scr-bulk-' || lpad(i::text, 3, '0'))
    from generate_series(211, 260) i
  ) then
    raise exception 'A stall cuisine tag search must return the 50 best displayable dishes of that stall: %', v_ids;
  end if;

  -- A stall-scoped search stays inside that stall.
  select array_agg(dish_id) into v_ids
  from public.search_dishes(p_query => 'Qvortexz Wak', p_venue_id => 'smoke-scr-v1', p_limit => 50)
  where dish_id = 'smoke-scr-near-1';
  if v_ids is distinct from array['smoke-scr-near-1'] then
    raise exception 'A stall-scoped search must still find the stall''s own near miss: %', v_ids;
  end if;
end;
$$;

select 'search_dishes_cold_reads_smoke_passed' as result;

rollback;
