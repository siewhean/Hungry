do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'catalog_corrections'
      and policyname = 'catalog_corrections_reporter_read'
  ) then
    raise exception 'catalog_corrections_reporter_read policy missing';
  end if;
end $$;
