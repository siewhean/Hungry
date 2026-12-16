-- Undo merge_places2.sql: puts every moved row back on its old place, where it has not been moved since.
do $$
declare t text; n bigint;
begin
  for t in select distinct tbl from app_private.building_merge_rows_v2_20261216 loop
    execute format('update public.%I x set building_id = r.old_building_id
                    from app_private.building_merge_rows_v2_20261216 r
                    where r.tbl = %L and x.id::text = r.row_id and x.building_id::text = r.new_building_id', t, t);
    get diagnostics n = row_count;
    raise notice '% rows put back: %', t, n;
  end loop;
end $$;
