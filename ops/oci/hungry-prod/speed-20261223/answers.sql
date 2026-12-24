-- Round 16 deploy check. Read-only: prints one fingerprint per search (items, order, cursor, counts).
-- Run before and after each change while the same catalog release is live, then diff the two files:
-- any difference means undo. 40 searches, one at a time, 10 s limit each.
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
begin transaction isolation level repeatable read read only;
set local statement_timeout = '10s';
set local request.jwt.claims = '{"role":"anon"}';
select 'release ' || id from public.catalog_releases where status = 'active';
select format($q$select 'dish | ' || %1$L || ' | page 1 ' || md5(a::text) || ' | page 2 ' || coalesce(md5(public.catalog_raw_dishes_page(p_query => %1$L, p_lat => 1.3404, p_lng => 103.709, p_sort => 'relevance', p_cursor => a->>'next_cursor')::text), '-') from (select public.catalog_raw_dishes_page(p_query => %1$L, p_lat => 1.3404, p_lng => 103.709, p_sort => 'relevance') as a offset 0) x$q$, t)
from unnest(array['chicken rice', 'fish soup', 'duck rice jurong', 'chicken rice bedok', 'bubble tea', 'chiken rice', 'laksa', 'kopi o', 'char kway teow', 'rice chicken']) t \gexec
select format($q$select 'stall | ' || %1$L || ' | page 1 ' || md5(a::text) || ' | page 2 ' || coalesce(md5(public.catalog_raw_venues_page(p_query => %1$L, p_lat => 1.3404, p_lng => 103.709, p_sort => 'relevance', p_cursor => a->>'next_cursor')::text), '-') from (select public.catalog_raw_venues_page(p_query => %1$L, p_lat => 1.3404, p_lng => 103.709, p_sort => 'relevance') as a offset 0) x$q$, t)
from unnest(array['chicken rice', 'fish soup', 'duck rice jurong', 'chicken rice bedok', 'bubble tea', 'chiken rice', 'laksa', 'kopi o', 'char kway teow', 'tian tian']) t \gexec
rollback;
