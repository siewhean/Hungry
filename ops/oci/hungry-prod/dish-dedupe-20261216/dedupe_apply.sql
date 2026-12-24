-- Applies the cleanup, then publishes a new dish list so the app stops showing the copies.
begin;
\ir dedupe_body.sql
commit;
\echo 'DEDUPE APPLIED'
select public.catalog_raw_publish_release(null, null);
select status, dish_total from public.catalog_releases where status = 'active';
\echo 'PUBLISHED'
