-- down-loses-data: removes only the function, its four indexes and the rate-rule row the up migration installed.
-- Undoes 20261218100000_first_letter_search: removes the first-letter read and its four indexes.
-- Nothing else used them; the dish and stall searches and catalog_suggest were never changed. Apps
-- that ask for it afterwards get "function not found" and hide their first-letter rows.
set local lock_timeout = '10s';
drop function if exists public.catalog_first_letter_search(text, double precision[], text[], double precision, double precision, integer, integer, uuid);
drop index if exists public.catalog_raw_dish_cards_first_letter_idx;
drop index if exists public.catalog_raw_dish_cards_first_two_letters_idx;
drop index if exists public.catalog_raw_venue_cards_first_letter_idx;
drop index if exists public.catalog_raw_venue_cards_first_two_letters_idx;
delete from app_private.request_rate_rules where route = 'rpc/catalog_first_letter_search';
