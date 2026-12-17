-- Renames places saved under a bare word ("Shopping Centre") to their real name ("Jurong Point") and
-- folds other records of the same place at the same postal code into it, so it shows as one card.
-- Moves stalls, dishes, drafts, posts and menu photos the same way the Dec 16 places merge did.
-- No place record is deleted. Run in one transaction: psql -1 -v ON_ERROR_STOP=1 -f fix_place_names.sql
-- Backup: app_private.place_name_fix_20261217 and app_private.place_name_fix_rows_20261217.
-- Undo: undo_fix_place_names.sql. Then publish a new catalog release so the app sees the names.
set local lock_timeout = '60s';
\i names_map.sql
create table app_private.place_name_fix_20261217 as
select g.postal_code, g.building_id, g.old_name, g.old_address, k.keep_id, k.new_name,
       (g.building_id = k.keep_id) renamed
from grp g join keeper k using (postal_code);
create table app_private.place_name_fix_rows_20261217 (
  tbl text not null, row_id text not null, old_building_id text not null, new_building_id text not null);

update public.buildings b
set name = f.new_name,
    address = regexp_replace(b.address, ',\s*' || regexp_replace(f.old_name, '([.()\[\]*+?^$|\\])', '\\\1', 'g') || '\s*,', ', ' || f.new_name || ',', 'i'),
    updated_at = now()
from app_private.place_name_fix_20261217 f
where f.renamed and b.id = f.building_id;

do $$
declare t text; n bigint;
begin
  foreach t in array array['venues', 'dishes', 'dishes_draft', 'posts', 'bites', 'stall_posts', 'menu_photo_submissions'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'building_id')
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'id') then
      execute format('insert into app_private.place_name_fix_rows_20261217
                      select %L, x.id::text, x.building_id::text, f.keep_id
                      from public.%I x join app_private.place_name_fix_20261217 f
                        on not f.renamed and f.building_id = x.building_id::text', t, t);
      execute format('update public.%I x set building_id = f.keep_id
                      from app_private.place_name_fix_20261217 f
                      where not f.renamed and f.building_id = x.building_id::text', t);
      get diagnostics n = row_count;
      raise notice '% rows moved: %', t, n;
    end if;
  end loop;
end $$;

select count(*) filter (where renamed) places_renamed, count(*) filter (where not renamed) records_folded
from app_private.place_name_fix_20261217;
select tbl, count(*) moved from app_private.place_name_fix_rows_20261217 group by tbl order by 2 desc;
select name, postal_code from public.buildings
where id in (select building_id from app_private.place_name_fix_20261217 where renamed) order by 1;
