-- Read only: old dish list releases, table sizes, and what else the database is busy with.
\echo '== Releases'
select r.id, r.status, r.created_at, (select count(*) from public.catalog_raw_dish_cards c where c.release_id = r.id) as dish_cards
from public.catalog_releases r order by r.created_at desc;
\echo '== Table sizes'
select relname, pg_size_pretty(pg_total_relation_size(oid)) as total_size, n_live_tup
from pg_class join pg_stat_user_tables using (relname)
where relname in ('catalog_raw_dish_cards','catalog_raw_dish_media','catalog_raw_venue_cards') and relkind = 'r';
\echo '== Other queries running now'
select pid, state, now() - query_start as running_for, left(regexp_replace(query, '\s+', ' ', 'g'), 100) as query
from pg_stat_activity where state <> 'idle' and pid <> pg_backend_pid() order by query_start;
