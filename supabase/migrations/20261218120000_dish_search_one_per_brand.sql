-- smoke: supabase/smoke/dish_search_one_per_brand.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead.
-- Dish search lists a chain's dish once (thread "Speed up data loading across the Hungry app", round 13).
--
-- Searching "over" listed Putien's Buddha Jumps Over The Wall once for every Putien outlet, so one
-- dish filled the page (owner's ask, Dec 18; the same as the Laksa ask of Dec 17). Now, of the
-- matching cards with the same stall name and the same dish name (case, spaces and punctuation
-- ignored), only the one closest to the viewer is listed; with no location, the first by id.
-- A stall's own menu (p_venue_id) is not grouped. Grouping happens before paging, so pages,
-- cursors and the match count all count the grouped list. Ranking and filters are unchanged.
-- Only these three places in the live body change, and the change stops if any is not found
-- exactly once. The old body is kept in app_private.dish_search_one_per_brand_backup.
-- Rollback: supabase/rollbacks/20261218120000_dish_search_one_per_brand.down.sql.

create table if not exists app_private.dish_search_one_per_brand_backup (
  saved_at timestamptz not null default now(),
  definition text not null
);
revoke all on table app_private.dish_search_one_per_brand_backup from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_dishes_page'::regproc);
  v_old1 text := $o$  ), page as materialized (
    select * from candidates c
$o$;
  v_new1 text := $n$  ), one_per_brand as materialized (
    -- One card per dish per chain: of the outlets with the same stall name and dish name, only the
    -- closest is listed (halal-confirmed first when filtering for halal). A stall's own menu is not grouped.
    select distinct on (
      case when p_venue_id is not null then c.id
        else coalesce(nullif(lower(regexp_replace(coalesce(c.venue_name, ''), '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.venue_id) end,
      coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id)
    ) c.*
    from candidates c
    order by
      case when p_venue_id is not null then c.id
        else coalesce(nullif(lower(regexp_replace(coalesce(c.venue_name, ''), '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.venue_id) end,
      coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id),
      (v_halal_filter and not c.search_halal_confirmed),
      c.computed_distance, c.id
  ), page as materialized (
    select * from one_per_brand c
$n$;
  v_old2 text := 'select 1 from candidates where not v_halal_filter or search_halal_confirmed limit 100';
  v_new2 text := 'select 1 from one_per_brand where not v_halal_filter or search_halal_confirmed limit 100';
  v_old3 text := '(select count(*)::integer from candidates where v_halal_filter and search_halal_unknown)';
  v_new3 text := '(select count(*)::integer from one_per_brand where v_halal_filter and search_halal_unknown)';
  v_n int;
begin
  if strpos(v_def, 'one_per_brand as materialized') > 0 then
    raise notice 'dish search already lists a chain''s dish once; nothing to do';
    return;
  end if;
  foreach v_n in array array[1, 2, 3] loop
    if (length(v_def) - length(replace(v_def, case v_n when 1 then v_old1 when 2 then v_old2 else v_old3 end, '')))
       / length(case v_n when 1 then v_old1 when 2 then v_old2 else v_old3 end) <> 1 then
      raise exception 'dish search does not have part % exactly once (changed by someone else?); nothing was changed', v_n;
    end if;
  end loop;
  insert into app_private.dish_search_one_per_brand_backup (definition) values (v_def);
  execute replace(replace(replace(v_def, v_old1, v_new1), v_old2, v_new2), v_old3, v_new3);
end
$patch$;
notify pgrst, 'reload schema';
