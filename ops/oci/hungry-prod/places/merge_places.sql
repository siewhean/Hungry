-- Folds duplicate place records into one per address (see merge_plan.sql) by moving every stall,
-- dish, draft, post and menu photo from the folded record to the kept one. No place record is
-- deleted; folded ones are left empty, so they drop off the food directory at the next publish.
-- Backup: app_private.building_merge_plan_20261216 and app_private.building_merge_rows_20261216.
-- Undo: unmerge_places.sql. Run as one transaction: psql -1 -v ON_ERROR_STOP=1 -f merge_places.sql
\i merge_plan.sql
create table app_private.building_merge_plan_20261216 as select * from merge_plan;
create table app_private.building_merge_rows_20261216 (
  tbl text not null, row_id text not null, old_building_id text not null, new_building_id text not null);
do $$
declare t text; n bigint;
begin
  foreach t in array array['venues', 'dishes', 'dishes_draft', 'posts', 'bites', 'stall_posts', 'menu_photo_submissions'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'building_id')
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'id') then
      execute format('insert into app_private.building_merge_rows_20261216
                      select %L, x.id::text, x.building_id::text, p.canonical_id
                      from public.%I x join app_private.building_merge_plan_20261216 p on p.dup_id = x.building_id::text', t, t);
      execute format('update public.%I x set building_id = p.canonical_id
                      from app_private.building_merge_plan_20261216 p where p.dup_id = x.building_id::text', t);
      get diagnostics n = row_count;
      raise notice '% rows moved: %', t, n;
    else
      raise notice '% skipped (no building_id or id column)', t;
    end if;
  end loop;
end $$;
select tbl, count(*) moved from app_private.building_merge_rows_20261216 group by tbl order by 2 desc;
select count(*) places_folded, count(distinct postal_code) addresses from app_private.building_merge_plan_20261216;
