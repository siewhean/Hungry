-- Smoke for 20261218100000_first_letter_search: the first-letter read exists with its settings and
-- grants, walks the new indexes, answers guests with popular cards and a signed-in diner with a
-- palate, refuses three letters, and leaves the dish and stall searches and catalog_suggest alone.
\set ON_ERROR_STOP on
-- The catalog reads need an app role in the request claims; the checks below run as a guest.
select set_config('request.jwt.claims', '{"role":"anon"}', false);
do $$
declare
  v_fn constant regprocedure := 'public.catalog_first_letter_search(text,double precision[],text[],double precision,double precision,integer,integer,uuid)'::regprocedure;
  v_conf text[];
  v_def text;
  v_release uuid := public.catalog_raw_release_for_read(null);
  v_letter text;
  v_answer jsonb;
  v_card jsonb;
  v_stall jsonb;
  v_venues text[];
  v_plan text;
begin
  select proconfig into v_conf from pg_proc where oid = v_fn;
  if not (select prosecdef from pg_proc where oid = v_fn) then raise exception 'first-letter search is not security definer'; end if;
  if not ('search_path=public, extensions' = any(v_conf)) then raise exception 'first-letter search search_path is %', v_conf; end if;
  if not ('jit=off' = any(v_conf)) then raise exception 'first-letter search still uses just-in-time compilation'; end if;
  if (select provolatile from pg_proc where oid = v_fn) <> 'v' then
    raise exception 'first-letter search must be volatile so the rate limiter can count it';
  end if;
  if not exists (select 1 from app_private.request_rate_rules where route = 'rpc/catalog_first_letter_search') then
    raise exception 'first-letter search has no rate limit';
  end if;
  if has_function_privilege('public', v_fn, 'execute') then raise exception 'first-letter search is executable by public'; end if;
  if not has_function_privilege('anon', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute') then
    raise exception 'guests and diners cannot call first-letter search';
  end if;
  v_def := pg_get_functiondef(v_fn);
  if strpos(v_def, 'catalog_raw_require_authenticated') = 0 then raise exception 'first-letter search skips the catalogue sign-in check'; end if;
  -- The existing searches are untouched by this migration.
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'first_letter') > 0
     or strpos(pg_get_functiondef('public.catalog_raw_venues_page'::regproc), 'first_letter') > 0
     or strpos(pg_get_functiondef('public.catalog_suggest(text,integer)'::regprocedure), 'first_letter') > 0 then
    raise exception 'an existing search function was changed';
  end if;
  if to_regclass('public.catalog_raw_dish_cards_first_letter_idx') is null
     or to_regclass('public.catalog_raw_dish_cards_first_two_letters_idx') is null
     or to_regclass('public.catalog_raw_venue_cards_first_letter_idx') is null
     or to_regclass('public.catalog_raw_venue_cards_first_two_letters_idx') is null then
    raise exception 'a first-letter index is missing';
  end if;

  -- The pool read walks the index for its length (never the whole release).
  for v_plan in execute format($q$explain (costs off) select c.id from public.catalog_raw_dish_cards c
      where c.release_id = %L and left(lower(c.name), 1) = 'c'
      order by coalesce(c.quality_score, -1::double precision) desc, c.review_count desc, c.id limit 400$q$, v_release) loop
    if v_plan ilike '%Seq Scan%' or v_plan ilike '%Sort%' then raise exception 'one-letter pool does not use its index: %', v_plan; end if;
  end loop;
  for v_plan in execute format($q$explain (costs off) select c.id from public.catalog_raw_dish_cards c
      where c.release_id = %L and left(lower(c.name), 2) = 'ch'
      order by coalesce(c.quality_score, -1::double precision) desc, c.review_count desc, c.id limit 400$q$, v_release) loop
    if v_plan ilike '%Seq Scan%' or v_plan ilike '%Sort%' then raise exception 'two-letter pool does not use its index: %', v_plan; end if;
  end loop;

  -- Every answer: only cards of the release, whose name starts with the letters, one dish per stall.
  foreach v_letter in array array['c', 'k', 'ch', 'N'] loop
    v_answer := public.catalog_first_letter_search(v_letter, p_dish_limit => 12, p_stall_limit => 3);
    if v_answer->>'basis' <> 'popular' then raise exception 'no palate sent but basis is %', v_answer->>'basis'; end if;
    if (v_answer->>'release_id')::uuid is distinct from v_release then raise exception 'answer is not from the live release'; end if;
    if jsonb_array_length(v_answer->'dishes') > 12 + 2 then raise exception 'too many dishes for %', v_letter; end if;
    if jsonb_array_length(v_answer->'stalls') > 3 then raise exception 'too many stalls for %', v_letter; end if;
    v_venues := '{}';
    for v_card in select value from jsonb_array_elements(v_answer->'dishes') loop
      if not starts_with(lower(v_card->>'name'), lower(v_letter)) then raise exception '% does not start with %', v_card->>'name', v_letter; end if;
      if not exists (select 1 from public.catalog_raw_dish_cards c where c.release_id = v_release and c.id = v_card->>'id') then
        raise exception 'dish % is not a card of the live release', v_card->>'id';
      end if;
      if v_card ? 'listing_location' or v_card ? 'quality_score' or v_card ? 'score' then raise exception 'internal columns leaked: %', v_card; end if;
      if (v_card->>'venue_id') = any(v_venues) then raise exception 'two dishes from stall % for %', v_card->>'venue_id', v_letter; end if;
      v_venues := v_venues || (v_card->>'venue_id');
    end loop;
    for v_stall in select value from jsonb_array_elements(v_answer->'stalls') loop
      if not starts_with(lower(v_stall->>'name'), lower(v_letter)) then raise exception 'stall % does not start with %', v_stall->>'name', v_letter; end if;
    end loop;
  end loop;

  -- Three letters belong to the full searches.
  v_answer := public.catalog_first_letter_search('chi');
  if jsonb_array_length(v_answer->'dishes') <> 0 or jsonb_array_length(v_answer->'stalls') <> 0 then
    raise exception 'three letters were answered';
  end if;
  -- A palate from someone not signed in is ignored: guests get what is popular.
  v_answer := public.catalog_first_letter_search('c', p_user_vector => array[9, 1, 1, 9, 9, 1]::double precision[]);
  if auth.uid() is null and v_answer->>'basis' <> 'popular' then raise exception 'a guest palate was used'; end if;
end $$;

begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select 'guest c' as read, jsonb_array_length(r->'dishes') as dishes, jsonb_array_length(r->'stalls') as stalls, r->>'basis' as basis
from (select public.catalog_first_letter_search('c', p_lat => 1.3404, p_lng => 103.7090) as r) x;
select 'guest k' as read, jsonb_array_length(r->'dishes') as dishes, jsonb_array_length(r->'stalls') as stalls, r->>'basis' as basis
from (select public.catalog_first_letter_search('k', p_lat => 1.3404, p_lng => 103.7090) as r) x;
\timing off
rollback;

begin;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-00000000f1a5"}', true);
set local role authenticated;
\timing on
select 'diner c' as read, jsonb_array_length(r->'dishes') as dishes, r->>'basis' as basis
from (select public.catalog_first_letter_search('c', p_user_vector => array[3, 8, 4, 6, 7, 5]::double precision[],
  p_lat => 1.3404, p_lng => 103.7090) as r) x;
select 'diner halal ch' as read, jsonb_array_length(r->'dishes') as dishes, r->>'basis' as basis
from (select public.catalog_first_letter_search('ch', p_user_vector => array[3, 8, 4, 6, 7, 5]::double precision[],
  p_dietary_flags => array['halal']) as r) x;
\timing off
rollback;
\echo 'FIRST LETTER SEARCH SMOKE OK'
select set_config('request.jwt.claims', '', false);
