-- Read-only check of search after a publish: release state, lookup rows per release, and the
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
 ('guest','suggest','KOI'),('guest','dishes','KOI'),('guest','stalls','KOI'),
 ('guest','dishes','koi'),('guest','stalls','koi'),
 ('diner','dishes','KOI'),('diner','stalls','KOI'),('diner','suggest','KOI');
create temp table koi_out(who text, call text, q text, ms numeric, items int, err text);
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
      insert into koi_out values (c.who, c.call, c.q, round(extract(epoch from clock_timestamp()-t0)*1000), v_items, null);
    exception when others then
      insert into koi_out values (c.who, c.call, c.q, round(extract(epoch from clock_timestamp()-t0)*1000), null, sqlstate || ' ' || left(sqlerrm, 160));
    end;
    perform set_config('role', 'postgres', true);
    perform set_config('statement_timeout', '0', true);
  end loop;
end $$;
\echo '== Search results for KOI (errors shown in err)'
select * from koi_out;
