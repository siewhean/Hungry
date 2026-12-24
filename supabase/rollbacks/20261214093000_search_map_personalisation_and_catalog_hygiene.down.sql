-- down-loses-data: removes search personalisation RPC, rate rule, and release hygiene helper
-- Rollback for 20261214093000_search_map_personalisation_and_catalog_hygiene.sql

drop function if exists app_private.assert_catalog_release_hygiene(uuid);
drop function if exists public.search_catalog_dishes_personalized(
  text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer
);

delete from app_private.request_rate_rules
where route = 'rpc/search_catalog_dishes_personalized';
