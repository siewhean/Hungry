-- smoke: supabase/smoke/speed_round10_suggest_menu.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed audit 2026-12-16, round 10 (thread "Speed up data loading across the Hungry app").
--
-- 1. Search suggestions (catalog_suggest). To offer food types for "chick" it read every dish card of
--    the live release whose food type contains the word (about 14,700 cards on about 8,500 table
--    pages) only to count them per food type. A small index on (release, food type) now lists the
--    release's distinct food types (a few hundred), the typed text is checked against each one, and
--    only the matching ones are counted, from the index. Same food types, same counts, same order.
--
-- 2. Stall menu pages (app_private.stall_menu_rows, behind get_stall_menu_page). The page runs as the
--    viewer, so the row security check on dishes (is the dish publishable, several lookups per dish)
--    ran on every dish of the stall before the first 20 were picked: 614 checks for the longest
--    menu. Now the stall's dishes are put in page order first (a small helper that reads only ids
--    and the page score), and each one is then read as the viewer, in that order, only until the page
--    is full. A dish the viewer may not see is skipped exactly as before, so every viewer (diner,
--    merchant, guest) gets the same dishes, order and cursor. The legacy window (installed apps,
--    search_dishes order) keeps its old candidate list.
--    Each shown dish then took one get_dish_detail call, and every call prepared the row security
--    helpers of dishes and venues again (about 7 ms a dish on the test copy). The page now reads the
--    same detail query inside its own query, copied from the live get_dish_detail when this runs
--    (each column cast to the type the function returns). Every page checks a fingerprint of
--    get_dish_detail first: if that function is changed later, pages call it as before (same
--    answer, old speed) until this step is redone.
--
-- 3. The slim search table from round 6 (public.catalog_dish_search_terms, about 600 MB) has not been
--    read since round 8 moved stall search to the per-name list. Its three triggers still copied every
--    published dish card into it. If no function, view or scheduled job other than its own copy
--    trigger mentions it, the triggers are switched off and the table is emptied (frees the disk; the
--    table, its triggers and indexes stay, so the rollback can refill it). Otherwise it is left as is.
--
-- Each change is checked against the exact live text first and raises (changing nothing) if that
-- differs. Safe to run twice. Rollback: supabase/rollbacks/20261217097000_speed_round10_suggest_menu.down.sql.

-- Checked first: both bodies are the expected ones (or already at round 10), and the owner can read
-- dishes without row security (the page order helper relies on it).
do $check$
declare
  v_suggest text := pg_get_functiondef('public.catalog_suggest(text,integer)'::regprocedure);
  v_menu text := pg_get_functiondef('app_private.stall_menu_rows(text,double precision,text,integer,boolean)'::regprocedure);
begin
  if strpos(v_suggest, 'distinct food types of the release (round 10)') = 0
     and strpos(v_suggest, $a$    select 'food_type'::text as kind, c.food_type as label, count(*) as weight, 0 as kind_rank, null::text as ref, null::text as sub
    from public.catalog_raw_dish_cards c
    where c.release_id = v_release and c.food_type is not null
      and (c.food_type ilike v_escaped || '%' or c.food_type ilike '% ' || v_escaped || '%')
    group by c.food_type
    union all
$a$) = 0 then
    raise exception 'catalog_suggest is not the expected version; round 10 not applied';
  end if;
  if strpos(v_menu, 'app_private.stall_menu_order_r10') = 0
     and strpos(v_menu, $b$  page as materialized (
    select c.*
    from candidates c
    where c.archived_at is null
      and not c.merchant_draft
      and (p_after_score is null
        or c.score < p_after_score
        or (c.score = p_after_score and c.id > p_after_id))
    order by c.score desc, c.id
    limit least(greatest(p_limit, 1), 51)
  )
$b$) = 0 then
    raise exception 'app_private.stall_menu_rows is not the expected version; round 10 not applied';
  end if;
  if not exists (select 1 from pg_roles where rolname = current_user and (rolsuper or rolbypassrls)) then
    raise exception 'role % cannot read dishes past row security; round 10 not applied', current_user;
  end if;
end
$check$;

create table if not exists app_private.speed_round10_backup (
  saved_at timestamptz not null default clock_timestamp(),
  fn text not null,
  definition text not null,
  primary key (fn, saved_at)
);
revoke all on table app_private.speed_round10_backup from public, anon, authenticated;

-- 1. Suggestions: distinct food types per release from a small index.
-- ops/oci/hungry-prod/speed-20261216/round10.sql builds it CONCURRENTLY first; this only builds it
-- where it is missing (a fresh database).
do $idx$
begin
  if to_regclass('public.catalog_raw_dish_cards_release_food_type_idx') is null then
    create index catalog_raw_dish_cards_release_food_type_idx
      on public.catalog_raw_dish_cards (release_id, food_type) where food_type is not null;
  end if;
end
$idx$;

do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_suggest(text,integer)'::regprocedure);
  v_old text := $old$    select 'food_type'::text as kind, c.food_type as label, count(*) as weight, 0 as kind_rank, null::text as ref, null::text as sub
    from public.catalog_raw_dish_cards c
    where c.release_id = v_release and c.food_type is not null
      and (c.food_type ilike v_escaped || '%' or c.food_type ilike '% ' || v_escaped || '%')
    group by c.food_type
    union all
$old$;
  v_new text := $new$    -- The distinct food types of the release (round 10), one index step each, then the matching ones
    -- counted from the same index: the counts are those of a group by over the release's cards.
    select 'food_type'::text as kind, ft.food_type as label,
      (select count(*) from public.catalog_raw_dish_cards c
        where c.release_id = v_release and c.food_type is not null and c.food_type = ft.food_type) as weight,
      0 as kind_rank, null::text as ref, null::text as sub
    from (
      with recursive types as (
        (select c.food_type from public.catalog_raw_dish_cards c
          where c.release_id = v_release and c.food_type is not null
          order by c.food_type limit 1)
        union all
        select (select c.food_type from public.catalog_raw_dish_cards c
                 where c.release_id = v_release and c.food_type is not null and c.food_type > t.food_type
                 order by c.food_type limit 1)
        from types t where t.food_type is not null
      )
      select types.food_type from types where types.food_type is not null
    ) ft
    where ft.food_type ilike v_escaped || '%' or ft.food_type ilike '% ' || v_escaped || '%'
    union all
$new$;
begin
  if strpos(v_def, 'distinct food types of the release (round 10)') > 0 then
    raise notice 'round 10 suggestions already applied';
    return;
  end if;
  if strpos(v_def, v_old) = 0 or strpos(substr(v_def, strpos(v_def, v_old) + 1), v_old) > 0 then
    raise exception 'catalog_suggest is not the expected version; round 10 not applied';
  end if;
  insert into app_private.speed_round10_backup (fn, definition) values ('catalog_suggest', v_def);
  execute replace(v_def, v_old, v_new);
end
$patch$;

-- 2. Stall menu pages: page order first, then the viewer's check dish by dish until the page is full.
-- Ids and page scores of the stall's dishes after the cursor, in page order, read past row security
-- (the same rows the old scan visited, drafts included). Not reachable through the API (app_private);
-- every row it names is read again as the viewer below before anything is shown.
create or replace function app_private.stall_menu_order_r10(
  p_venue_id text,
  p_after_score double precision,
  p_after_id text
)
returns table (dish_id text, score double precision)
language sql
stable
security definer
rows 100
set search_path = pg_catalog, public
as $$
  select o.id, o.score
  from (
    select
      d.id,
      round((0.55::double precision
        + 0.25 * least(greatest(d.rating_avg::double precision / 5, 0), 1)
        + 0.20 * greatest(0, 1 - d.distance_meters::double precision / 2500)
      )::numeric, 6)::double precision as score
    from public.dishes d
    where d.venue_id = p_venue_id
      and d.archived_at is null
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
  ) o
  where p_after_score is null
    or o.score < p_after_score
    or (o.score = p_after_score and o.id > p_after_id)
  order by o.score desc, o.id;
$$;
revoke all on function app_private.stall_menu_order_r10(text, double precision, text) from public, anon, authenticated;
grant execute on function app_private.stall_menu_order_r10(text, double precision, text) to anon, authenticated, service_role;

-- The dish detail of each page row: the same row public.get_dish_detail(p.id) returns, read inside
-- the page query (round 10). Called once per dish, get_dish_detail prepared the row security helpers
-- of dishes and venues again on every call; read here, they are prepared once per page. Its query is
-- copied from the live get_dish_detail when this runs, with each column cast to the type the function
-- returns, and a fingerprint of the function is checked on every page: if get_dish_detail is changed
-- later, pages call it again as before (same answer, old speed) until this is redone.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.stall_menu_rows(text,double precision,text,integer,boolean)'::regprocedure);
  v_fn regprocedure := to_regprocedure('public.get_dish_detail(text)');
  v_src text;
  v_body text;
  v_cols text;
  v_print text;
  v_guard text;
  v_old text := $old$  page as materialized (
    select c.*
    from candidates c
    where c.archived_at is null
      and not c.merchant_draft
      and (p_after_score is null
        or c.score < p_after_score
        or (c.score = p_after_score and c.id > p_after_id))
    order by c.score desc, c.id
    limit least(greatest(p_limit, 1), 51)
  )
$old$;
  v_new text := $new$  page as materialized (
    -- Legacy window: every candidate as before.
    select l.* from (
      select c.*
      from candidates c
      where c.archived_at is null
        and not c.merchant_draft
        and (p_after_score is null
          or c.score < p_after_score
          or (c.score = p_after_score and c.id > p_after_id))
      order by c.score desc, c.id
      limit least(greatest(p_limit, 1), 51)
    ) l
    where p_legacy is true
    union all
    -- Pages (round 10): the stall's dishes in page order (ids and page scores only), each then read
    -- as the viewer, in that order, only until the page is full. A dish the viewer may not see is
    -- skipped as before; the page is the same.
    select x.* from (
      select v.id, v.archived_at, v.merchant_draft, v.food_type, v.course, v.cuisine_tags, v.score
      from app_private.stall_menu_order_r10(p_venue_id, p_after_score, p_after_id) with ordinality as o(dish_id, score, ord)
      cross join lateral (
        select d.id, d.archived_at, d.merchant_draft, d.food_type, d.course, d.cuisine_tags,
          round((0.55::double precision
            + 0.25 * least(greatest(d.rating_avg::double precision / 5, 0), 1)
            + 0.20 * greatest(0, 1 - d.distance_meters::double precision / 2500)
          )::numeric, 6)::double precision as score
        from public.dishes d
        join public.buildings b on b.id = d.building_id
        -- By id only (the order step already kept this stall's dishes), so each dish is looked up on
        -- its own as the list is read, never the whole stall at once.
        where d.id = o.dish_id
          and d.archived_at is null
          and not d.merchant_draft
          and public.catalog_menu_is_displayable(
            d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
          )
      ) v
      order by o.ord
      limit least(greatest(p_limit, 1), 51)
    ) x
    where p_legacy is not true
  )
$new$;
  v_old_detail text := E'  cross join lateral public.get_dish_detail(p.id) d\n';
  v_new_detail text;
begin
  if strpos(v_def, 'app_private.stall_menu_order_r10') > 0 then
    raise notice 'round 10 stall menu already applied';
    return;
  end if;
  if strpos(v_def, v_old) = 0 or strpos(substr(v_def, strpos(v_def, v_old) + 1), v_old) > 0
     or strpos(v_def, v_old_detail) = 0 or strpos(substr(v_def, strpos(v_def, v_old_detail) + 1), v_old_detail) > 0 then
    raise exception 'app_private.stall_menu_rows is not the expected version; round 10 not applied';
  end if;
  -- get_dish_detail must be one plain SQL query on its one argument, run as the caller.
  select f.prosrc,
    md5(concat_ws('|', f.prosrc, f.prolang::text, f.prosecdef::text, f.provolatile::text, f.proretset::text,
      coalesce(f.proconfig::text, ''), coalesce(f.proallargtypes::text, ''), coalesce(f.proargmodes::text, ''), coalesce(f.proargnames::text, '')))
  into v_src, v_print
  from pg_proc f
  where f.oid = v_fn and f.prolang = (select l.oid from pg_language l where l.lanname = 'sql')
    and not f.prosecdef and f.proretset and f.proargnames[1] = 'p_dish_id' and f.pronargs = 1;
  v_body := regexp_replace(coalesce(v_src, ''), ';\s*$', '');
  if v_src is null
     or v_body !~* '^\s*select\s'
     or strpos(regexp_replace(v_body, '--[^\n]*', '', 'g'), ';') > 0
     or strpos(v_body, '$') > 0
     or (select count(*) from regexp_matches(v_body, '\mp_dish_id\M', 'g')) <> 1 then
    -- Not a shape that can be read in place: pages keep calling get_dish_detail once per dish.
    raise notice 'public.get_dish_detail is not one plain query on p_dish_id; stall menu pages keep calling it per dish';
    insert into app_private.speed_round10_backup (fn, definition) values ('stall_menu_rows', v_def);
    execute replace(v_def, v_old, v_new);
    return;
  end if;
  select string_agg(format('g.%I::%s as %I', a.name, format_type(a.typ, null), a.name), ', ' order by a.ord)
  into v_cols
  from pg_proc f
  cross join lateral unnest(f.proallargtypes, f.proargmodes, f.proargnames) with ordinality as a(typ, mode, name, ord)
  where f.oid = v_fn and a.mode = 't';
  v_guard := format($g$ (select coalesce((select md5(concat_ws('|', f.prosrc, f.prolang::text, f.prosecdef::text, f.provolatile::text, f.proretset::text,
      coalesce(f.proconfig::text, ''), coalesce(f.proallargtypes::text, ''), coalesce(f.proargmodes::text, ''), coalesce(f.proargnames::text, '')))
      from pg_catalog.pg_proc f where f.oid = to_regprocedure('public.get_dish_detail(text)')), '') = %L)$g$, v_print);
  v_new := regexp_replace(v_new, '\n$', '') || E',\n  detail_guard as materialized (\n'
    || E'    -- Is public.get_dish_detail still the version copied into the page query below (round 10)?\n'
    || E'    select' || v_guard || E' as same\n  )\n';
  v_new_detail := E'  cross join lateral (\n'
    || E'    -- public.get_dish_detail(p.id), read here (round 10) while it is the version copied below\n'
    || E'    select ' || v_cols || E'\n    from (\n'
    || regexp_replace(v_body, '\mp_dish_id\M', 'p.id') || E'\n    ) g\n'
    || E'    where (select dg.same from detail_guard dg)\n'
    || E'    union all\n'
    || E'    select g.* from public.get_dish_detail(p.id) g\n'
    || E'    where not (select dg.same from detail_guard dg)\n'
    || E'  ) d\n';
  insert into app_private.speed_round10_backup (fn, definition) values ('stall_menu_rows', v_def);
  execute replace(replace(v_def, v_old, v_new), v_old_detail, v_new_detail);
end
$patch$;

-- 3. Retire the round 6 slim search table, only if nothing but its own copy trigger mentions it.
do $retire$
declare
  v_sync regprocedure := to_regprocedure('app_private.catalog_dish_search_terms_sync()');
  v_readers text;
begin
  if to_regclass('public.catalog_dish_search_terms') is null then
    raise notice 'catalog_dish_search_terms does not exist; nothing to retire';
    return;
  end if;
  select string_agg(r, ', ') into v_readers from (
    select 'function ' || p.oid::regprocedure::text as r
    from pg_proc p
    where p.prosrc ilike '%catalog_dish_search_terms%'
      and p.oid is distinct from v_sync::oid
    union all
    select 'view ' || r.ev_class::regclass::text
    from pg_depend d join pg_rewrite r on r.oid = d.objid
    where d.classid = 'pg_rewrite'::regclass
      and d.refobjid = 'public.catalog_dish_search_terms'::regclass
      and r.ev_class <> 'public.catalog_dish_search_terms'::regclass
    union all
    select 'trigger ' || t.tgname || ' on ' || t.tgrelid::regclass::text
    from pg_trigger t
    where t.tgfoid is distinct from v_sync::oid
      and t.tgfoid in (select p.oid from pg_proc p where p.prosrc ilike '%catalog_dish_search_terms%')
  ) x;
  if v_readers is null and exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select string_agg('scheduled job ' || jobname, ', ') from cron.job where command ilike '%catalog_dish_search_terms%'$q$
      into v_readers;
  end if;
  if v_readers is not null then
    raise notice 'catalog_dish_search_terms kept: still mentioned by %', v_readers;
    return;
  end if;
  -- Writers (publishing, release removal) wait on the card table while this runs.
  lock table public.catalog_raw_dish_cards in share row exclusive mode;
  if exists (select 1 from pg_trigger where tgrelid = 'public.catalog_raw_dish_cards'::regclass
               and tgname in ('catalog_dish_search_terms_ins', 'catalog_dish_search_terms_upd', 'catalog_dish_search_terms_del')
               and tgenabled <> 'D') then
    alter table public.catalog_raw_dish_cards disable trigger catalog_dish_search_terms_ins;
    alter table public.catalog_raw_dish_cards disable trigger catalog_dish_search_terms_upd;
    alter table public.catalog_raw_dish_cards disable trigger catalog_dish_search_terms_del;
  end if;
  truncate public.catalog_dish_search_terms;
  comment on table public.catalog_dish_search_terms is
    'Retired by speed round 10 (20261217097000): not read since round 8, copy triggers switched off, emptied. The round 10 rollback refills it and switches the triggers back on.';
  raise notice 'catalog_dish_search_terms retired: copy triggers off, table emptied';
end
$retire$;

notify pgrst, 'reload schema';
