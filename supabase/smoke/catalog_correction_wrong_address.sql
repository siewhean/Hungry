do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    where t.relname = 'catalog_corrections'
      and c.conname = 'catalog_corrections_kind_check'
      and pg_get_constraintdef(c.oid) like '%wrong_address%'
  ) then
    raise exception 'catalog_corrections_kind_check missing wrong_address';
  end if;
end $$;
