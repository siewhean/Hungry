-- Read-only check of search for "Tori-Q" after a publish: release state, lookup rows per release, and the
-- searches the app sends for one word, run as a guest and as a signed-in diner, with errors caught.
\set ON_ERROR_STOP off
\pset pager off
\echo '== Releases'
select id, status, created_at from public.catalog_releases order by created_at desc limit 5;
\echo '== Cards and stall search name rows per stored release'
select r.id, r.status,
  (select count(*) from public.catalog_raw_dish_cards c where c.release_id = r.id) as dish_cards,
  (select count(*) from public.catalog_raw_venue_cards v where v.release_id = r.id) as stall_cards,
  (select count(*) from public.catalog_dish_search_names n where n.release_id = r.id) as name_rows
from public.catalog_releases r where r.status in ('active','retired','building') order by r.created_at desc;
\echo '== Search function versions (round markers present?)'
select p.proname, md5(pg_get_functiondef(p.oid)) as body_md5,
  strpos(pg_get_functiondef(p.oid), 'catalog_dish_search_names') > 0 as reads_name_list,
  strpos(pg_get_functiondef(p.oid), 'catalog_dish_search_terms') > 0 as reads_round6_list
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('catalog_raw_dishes_page','catalog_raw_venues_page','catalog_suggest');
\echo '== Recent errors from search calls (last 30 minutes of the server log are not readable here; pg_stat shows counts only)'
create temp table koi_cases(who text, call text, q text);
insert into koi_cases values
 ('guest','suggest','Tori-Q'),('guest','dishes','Tori-Q'),('guest','stalls','Tori-Q'),
 ('guest','stalls','Tori'),('guest','stalls','tori q'),('guest','stalls','ToriQ'),
 ('diner','suggest','Tori-Q'),('diner','dishes','Tori-Q'),('diner','stalls','Tori-Q'),
 ('diner','stalls','Tori'),('guest','suggest','Tor'),('guest','dishes','Tor');
create temp table koi_out(who text, call text, q text, ms numeric, items int, err text, first_names text);
grant all on koi_cases, koi_out to anon, authenticated;
do $$
declare c record; t0 timestamptz; r jsonb; v_items int;
begin
  for c in select * from koi_cases loop
    if c.who = 'guest' then
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
    else
      perform set_config('request.jwt.claims', '{"sub":"3eb83a98-e464-445b-b805-cc0e9c1e3614","role":"authenticated"}', true);
      perform set_config('role', 'authenticated', true);
    end if;
    perform set_config('statement_timeout', case when c.who = 'guest' then '3s' else '8s' end, true);
    t0 := clock_timestamp();
    begin
      if c.call = 'suggest' then
        r := to_jsonb(public.catalog_suggest(c.q, 8));
        v_items := case when jsonb_typeof(r) = 'array' then jsonb_array_length(r) else null end;
      elsif c.call = 'dishes' then
        r := to_jsonb(public.catalog_raw_dishes_page(p_query => c.q, p_lat => 1.340, p_lng => 103.709, p_sort => 'relevance', p_limit => 24));
        v_items := jsonb_array_length(coalesce(r->'items', '[]'::jsonb));
      else
        r := to_jsonb(public.catalog_raw_venues_page(p_query => c.q, p_lat => 1.340, p_lng => 103.709, p_sort => 'relevance', p_limit => 24));
        v_items := jsonb_array_length(coalesce(r->'items', '[]'::jsonb));
      end if;
      insert into koi_out values (c.who, c.call, c.q, round(extract(epoch from clock_timestamp()-t0)*1000), v_items, null,
        (select string_agg(coalesce(e->>'name', e->>'label', e::text), ' | ') from (select e from jsonb_array_elements(case when jsonb_typeof(r) = 'array' then r else coalesce(r->'items', '[]'::jsonb) end) e limit 4) z));
    exception when others then
      insert into koi_out values (c.who, c.call, c.q, round(extract(epoch from clock_timestamp()-t0)*1000), null, sqlstate || ' ' || left(sqlerrm, 160), null);
    end;
    perform set_config('role', 'postgres', true);
    perform set_config('statement_timeout', '0', true);
  end loop;
end $$;
\echo '== Search results (errors shown in err); top stall names returned'
select o.* from koi_out o;
\echo '== Tori-Q cards in the active release'
select (select count(*) from public.catalog_raw_venue_cards v where v.release_id = r.id and v.name ilike '%tori%q%') as tori_q_stalls,
  (select count(*) from public.catalog_raw_dish_cards c where c.release_id = r.id and c.venue_id in (
     select v.id from public.catalog_raw_venue_cards v where v.release_id = r.id and v.name ilike '%tori%q%')) as tori_q_dishes,
  (select string_agg(distinct v.name, ', ') from public.catalog_raw_venue_cards v where v.release_id = r.id and v.name ilike '%tori%') as names_like_tori
from public.catalog_releases r where r.status = 'active';
\echo '== First-letter read for t and to'
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select 't' as prefix, jsonb_array_length(r->'dishes') as dishes, jsonb_array_length(r->'stalls') as stalls,
  (select string_agg(s->>'name', ', ') from jsonb_array_elements(r->'stalls') s) as stall_names
from (select public.catalog_first_letter_search('t') as r) x
union all
select 'to', jsonb_array_length(r->'dishes'), jsonb_array_length(r->'stalls'),
  (select string_agg(s->>'name', ', ') from jsonb_array_elements(r->'stalls') s)
from (select public.catalog_first_letter_search('to') as r) x;
select set_config('request.jwt.claims', '', false);
