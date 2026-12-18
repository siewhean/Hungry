-- Takes the menu numbers off dish names, then publishes a new dish list so the app shows them.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
\ir dish_numbers_body.sql
commit;
\echo 'DISH NUMBERS REMOVED'
select public.catalog_raw_publish_release(null, null);
select id, status, dish_total from public.catalog_releases where status = 'active';
select count(*) as numbered_names_left_in_the_app from public.catalog_raw_dish_cards
where release_id = (select id from public.catalog_releases where status = 'active')
  and name ~ '^\s*[A-Za-z]{0,2}[0-9]{1,3}[A-Za-z]?\s*[.)]\s+';
\echo 'PUBLISHED'
