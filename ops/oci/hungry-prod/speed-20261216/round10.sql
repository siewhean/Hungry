-- Speed round 10 on the live database: search suggestions count food types from a small new index,
-- stall menu pages check dishes for the viewer only until the page is full, and the round 6 slim
-- search table (about 600 MB, unread since round 8) is retired if nothing else mentions it.
-- Step 1 builds the index CONCURRENTLY (searches and publishing keep running; a few minutes).
-- Step 2 is one transaction: it holds publishing and release removal (writers on the card tables),
-- runs suggestions and stall menu pages (diner, merchant and guest, first pages and later pages)
-- before and after the change, and stops, changing nothing, if any answer differs.
-- Undo: STEP=undo10 (supabase/rollbacks/20261217097000_speed_round10_suggest_menu.down.sql).
\set ON_ERROR_STOP on
\timing on
set statement_timeout = 0;
set lock_timeout = 0;
\echo '== 1. Index on (release, food type), built without blocking (waits for older transactions to end)'
-- A build that stopped half way leaves an index that is not ready: remove it and build again.
select 'drop index concurrently public.catalog_raw_dish_cards_release_food_type_idx'
from pg_index i
where i.indexrelid = to_regclass('public.catalog_raw_dish_cards_release_food_type_idx') and not i.indisvalid
\gexec
create index concurrently if not exists catalog_raw_dish_cards_release_food_type_idx
  on public.catalog_raw_dish_cards (release_id, food_type) where food_type is not null;
select c.relname as index_name, i.indisvalid as ready, pg_size_pretty(pg_relation_size(c.oid)) as size
from pg_index i join pg_class c on c.oid = i.indexrelid
where c.relname = 'catalog_raw_dish_cards_release_food_type_idx';
reset statement_timeout;
reset lock_timeout;

\echo '== 2. Round 10 with a same-answers check'
begin;
set local lock_timeout = '30s';
set local statement_timeout = '15min';
-- Publishing and release removal wait from here to the commit (the slim table's copy triggers change).
lock table public.catalog_releases, public.catalog_raw_dish_cards in share row exclusive mode;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

\echo '-- Who still mentions the round 6 slim search table (only its own copy trigger function may)'
select 'function ' || p.oid::regprocedure::text as mentioned_by
from pg_proc p
where p.prosrc ilike '%catalog_dish_search_terms%'
  and p.oid is distinct from to_regprocedure('app_private.catalog_dish_search_terms_sync()')::oid
union all
select 'view ' || r.ev_class::regclass::text
from pg_depend d join pg_rewrite r on r.oid = d.objid
where d.classid = 'pg_rewrite'::regclass and d.refobjid = to_regclass('public.catalog_dish_search_terms')
  and r.ev_class <> to_regclass('public.catalog_dish_search_terms');
select relname, n_live_tup, seq_scan, idx_scan, pg_size_pretty(pg_total_relation_size(relid)) as size
from pg_stat_user_tables where relname = 'catalog_dish_search_terms';

-- Suggestion cases (run as the app's guest claims; the function checks access itself).
create temp table r10_suggest (n int, prefix text, lim int, before_result jsonb, before_err text, before_ms numeric) on commit drop;
insert into r10_suggest (n, prefix, lim) values
 (1, 'chick', 8), (2, 'ch', 8), (3, 'chicken rice', 8), (4, 'nasi', 8), (5, 'laksa', 8), (6, 'kopi', 8),
 (7, 'bubble', 3), (8, 'laska', 8), (9, 'zz', 8), (10, 'mcd', 8), (11, 'noodle', 8), (12, 'fried', 20),
 (13, 'Chicken Dishes', 8), (14, 'c_icken', 8), (15, '50%', 8), (16, 'ri', 8), (17, 'tea', 1), (18, '', 8),
 (19, null, 8), (20, 'a', 8), (21, 'western', 8), (22, 'drink', 8);

-- Stall menu cases: the stall the audit uses (most dish cards in the live release), the stall with the
-- most dishes, the stall with the most dishes a diner may not see (among the 200 largest), and stalls
-- ranked 10, 100 and 1,000 by dish count.
create temp table r10_venues (k text, venue_id text) on commit drop;
create unique index on r10_venues (venue_id);
insert into r10_venues
select 'audit stall', (select c.venue_id from public.catalog_raw_dish_cards c
  where c.release_id = public.catalog_raw_release_for_read(null) group by c.venue_id order by count(*) desc limit 1);
insert into r10_venues
select 'rank ' || r, venue_id from (
  select d.venue_id, row_number() over (order by count(*) desc, d.venue_id) as r
  from public.dishes d where d.venue_id is not null group by d.venue_id
) x where r in (1, 10, 100, 1000)
on conflict (venue_id) do nothing;
insert into r10_venues
select 'most hidden', venue_id from (
  select d.venue_id from public.dishes d
  where d.venue_id in (select venue_id from (select venue_id, count(*) from public.dishes where venue_id is not null
                                             group by venue_id order by count(*) desc limit 200) t)
    and d.archived_at is null and not d.merchant_draft
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
    and not public.dish_is_consumer_publishable_r32(d.id, d.venue_id, d.archived_at, d.merchant_draft,
      d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256)
  group by d.venue_id order by count(*) desc, d.venue_id limit 1
) h
on conflict (venue_id) do nothing;
delete from r10_venues where venue_id is null;
-- Viewers: a diner (no merchant rights), a merchant who manages one of these stalls (or any merchant),
-- and a guest.
create temp table r10_viewers (who text, claims text) on commit drop;
insert into r10_viewers values ('diner', json_build_object('sub', '00000000-0000-4000-8000-00000000d1e7', 'role', 'authenticated')::text);
insert into r10_viewers
select 'merchant', json_build_object('sub', u, 'role', 'authenticated')::text
from (
  select coalesce(ma.user_id, mr.user_id) as u
  from public.merchant_outlets mo
  left join public.merchant_accounts ma on ma.id = mo.merchant_account_id
  left join public.merchant_roles mr on mr.merchant_account_id = mo.merchant_account_id and mr.role in ('owner', 'manager')
  where coalesce(ma.user_id, mr.user_id) is not null
  order by (mo.venue_id in (select venue_id from r10_venues)) desc, mo.venue_id
  limit 1
) m;
insert into r10_venues
select 'merchant stall', mo.venue_id
from public.merchant_outlets mo
left join public.merchant_accounts ma on ma.id = mo.merchant_account_id
left join public.merchant_roles mr on mr.merchant_account_id = mo.merchant_account_id and mr.role in ('owner', 'manager')
where json_build_object('sub', coalesce(ma.user_id, mr.user_id), 'role', 'authenticated')::text = (select claims from r10_viewers where who = 'merchant')
  and mo.venue_id not in (select venue_id from r10_venues)
order by mo.venue_id limit 1;
insert into r10_viewers values ('guest', '{"role":"anon"}');
select k, venue_id, (select count(*) from public.dishes d where d.venue_id = v.venue_id) as dishes from r10_venues v order by k;
select who from r10_viewers order by who;

-- Each case: page 1, 2 and 3 of 20, page 1 of 50, page 1 and 2 of 1, and the legacy window.
create temp table r10_menu (who text, venue_id text, lim int, page int, before_result jsonb, before_err text, before_ms numeric,
  after_result jsonb, after_err text, after_ms numeric) on commit drop;
grant all on r10_suggest, r10_menu, r10_viewers, r10_venues to anon, authenticated;
create function pg_temp.r10_run_menu(p_who text, p_after boolean) returns void language plpgsql as $$
declare v record; l int; p int; c text; d jsonb; nc text; e text; t0 timestamptz; ms numeric;
begin
  for v in select venue_id from r10_venues order by k loop
    foreach l in array array[20, 50, 1, -1] loop
      c := null;
      for p in 1 .. case l when 20 then 3 when 1 then 2 else 1 end loop
        d := null; nc := null; e := null; t0 := clock_timestamp();
        begin
          if l = -1 then
            select jsonb_agg(jsonb_build_array(m.dish_id, m.rank_score, m.item)) into d
            from app_private.stall_menu_rows(v.venue_id, null, null, 50, true) m;
          else
            select jsonb_build_object('dishes', m.dishes, 'next_cursor', m.next_cursor), m.next_cursor into d, nc
            from public.get_stall_menu_page(v.venue_id, c, l) m;
          end if;
        exception when others then e := sqlerrm;
        end;
        ms := round(extract(epoch from clock_timestamp() - t0) * 1000);
        if p_after then
          update r10_menu set after_result = d, after_err = e, after_ms = ms
          where who = p_who and venue_id = v.venue_id and lim = l and page = p;
        else
          insert into r10_menu values (p_who, v.venue_id, l, p, d, e, ms);
        end if;
        exit when nc is null;
        c := nc;
      end loop;
    end loop;
  end loop;
end $$;
grant execute on function pg_temp.r10_run_menu(text, boolean) to anon, authenticated;

-- Before
do $$
declare r record; v jsonb; e text; t0 timestamptz;
begin
  for r in select * from r10_suggest order by n loop
    v := null; e := null; t0 := clock_timestamp();
    begin v := public.catalog_suggest(r.prefix, r.lim); exception when others then e := sqlerrm; end;
    update r10_suggest set before_result = v, before_err = e, before_ms = round(extract(epoch from clock_timestamp() - t0) * 1000, 1) where n = r.n;
  end loop;
end $$;
select set_config('request.jwt.claims', claims, true) from r10_viewers where who = 'diner';
set local role authenticated;
select pg_temp.r10_run_menu('diner', false);
reset role;
select count(*) > 0 as has_merchant from r10_viewers where who = 'merchant' \gset
\if :has_merchant
select set_config('request.jwt.claims', claims, true) from r10_viewers where who = 'merchant';
set local role authenticated;
select pg_temp.r10_run_menu('merchant', false);
reset role;
\endif
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.r10_run_menu('guest', false);
reset role;

\ir 20261217097000_speed_round10_suggest_menu.sql

-- After: the same calls must give the same answers (or the same error).
do $$
declare r record; v jsonb; e text; t0 timestamptz; ms numeric;
begin
  for r in select * from r10_suggest order by n loop
    v := null; e := null; t0 := clock_timestamp();
    begin v := public.catalog_suggest(r.prefix, r.lim); exception when others then e := sqlerrm; end;
    ms := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
    if v is distinct from r.before_result or e is distinct from r.before_err then
      raise exception 'suggestions for % (limit %) differ after round 10; nothing was changed', coalesce(quote_literal(r.prefix), 'null'), r.lim;
    end if;
    raise notice 'suggest %: same answer (% items), % ms before, % ms after', coalesce(quote_literal(r.prefix), 'null'),
      coalesce(jsonb_array_length(v)::text, 'error: ' || e), r.before_ms, ms;
  end loop;
end $$;
select set_config('request.jwt.claims', claims, true) from r10_viewers where who = 'diner';
set local role authenticated;
select pg_temp.r10_run_menu('diner', true);
reset role;
\if :has_merchant
select set_config('request.jwt.claims', claims, true) from r10_viewers where who = 'merchant';
set local role authenticated;
select pg_temp.r10_run_menu('merchant', true);
reset role;
\endif
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.r10_run_menu('guest', true);
reset role;
do $$
declare v_bad record; v_n integer;
begin
  select * into v_bad from r10_menu
  where after_result is distinct from before_result or after_err is distinct from before_err
  order by who, venue_id, lim, page limit 1;
  if found then
    raise exception 'stall menu for % at % (limit %, page %) differs after round 10; nothing was changed',
      v_bad.who, v_bad.venue_id, case v_bad.lim when -1 then 'legacy window' else v_bad.lim::text end, v_bad.page;
  end if;
  select count(*) into v_n from r10_menu;
  raise notice 'stall menu: % calls, all the same answer', v_n;
end $$;
select who, v.k as stall, case lim when -1 then 'legacy' else lim::text end as page_size, page,
  coalesce(jsonb_array_length(coalesce(before_result->'dishes', case when lim = -1 then before_result end))::text, 'error') as dishes,
  before_ms, after_ms
from r10_menu m join r10_venues v using (venue_id)
order by who, v.k, lim desc, page;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261217097000', 'speed_round10_suggest_menu') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261217097000') is distinct from 'speed_round10_suggest_menu' then
    raise exception 'migration version 20261217097000 is already used by another migration';
  end if;
end $$;
commit;
select status, count(*) as releases from public.catalog_releases group by status order by status;
select pg_size_pretty(pg_total_relation_size('public.catalog_dish_search_terms')) as slim_table_now;
\ir speed_round10_suggest_menu.sql
\echo 'ROUND 10 APPLIED'
