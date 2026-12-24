-- Smoke verification for 20261214093000_search_map_personalisation_and_catalog_hygiene.sql
do $$
begin
  assert exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'search_catalog_dishes_personalized' and p.provolatile = 'v'
  ), 'search_catalog_dishes_personalized RPC missing or not VOLATILE';
end $$;
