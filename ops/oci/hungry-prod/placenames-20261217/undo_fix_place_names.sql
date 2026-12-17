-- Undo fix_place_names.sql: puts every moved row back and restores the old names and addresses.
-- Run: psql -1 -v ON_ERROR_STOP=1 -f undo_fix_place_names.sql, then publish a new catalog release.
do $$
declare t text;
begin
  for t in select distinct tbl from app_private.place_name_fix_rows_20261217 loop
    execute format('update public.%I x set building_id = r.old_building_id
                    from app_private.place_name_fix_rows_20261217 r
                    where r.tbl = %L and r.row_id = x.id::text', t, t);
  end loop;
end $$;
update public.buildings b set name = f.old_name, address = f.old_address, updated_at = now()
from app_private.place_name_fix_20261217 f where f.renamed and b.id = f.building_id;
drop table app_private.place_name_fix_rows_20261217;
drop table app_private.place_name_fix_20261217;
