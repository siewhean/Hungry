-- Hungry speed audit, part 1: what real traffic costs on the live database (read only).
-- Nothing is written: it only reads statistics views. Run through perf/app-audit.sh, or on the VM:
--   docker exec -i hungry-prod-db psql -U postgres -d postgres -X -f - < app-audit-snapshot.sql
\set ON_ERROR_STOP off
\pset footer off
\pset pager off
set statement_timeout = '60s';

\echo '== A. Server settings that decide speed =='
select name, setting, unit from pg_settings
where name in ('shared_buffers','effective_cache_size','work_mem','random_page_cost','max_connections',
               'jit','track_io_timing','pg_stat_statements.track','shared_preload_libraries')
order by name;
select r.rolname, coalesce(array_to_string(r.rolconfig, ' '), '(none)') as role_settings
from pg_roles r where r.rolname in ('anon','authenticated','authenticator','service_role') order by 1;

\echo
\echo '== B. Is per-query tracking on? =='
select extname, extversion, n.nspname as schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace
where extname in ('pg_stat_statements','postgis','pg_trgm','btree_gist');

-- pg_stat_statements lives in "extensions" on Supabase images.
set search_path = public, extensions;

\echo
\echo '== C. Statistics collected since =='
select stats_reset, dealloc from pg_stat_statements_info;

\echo
\echo '== D. Every app call (one line per database function), slowest average first =='
\echo '   calls, average, worst and total time in ms; disk_pct = share of data read from disk, not memory'
with s as (
  select coalesce(substring(query from '"public"\."([a-z0-9_]+)"\('),
                  substring(query from 'public\.([a-z0-9_]+)\('),
                  'table read: ' || substring(query from 'FROM "public"\."([a-z0-9_]+)"')) as call,
         calls, total_exec_time, mean_exec_time, max_exec_time, rows, shared_blks_hit, shared_blks_read
  from pg_stat_statements
  where dbid = (select oid from pg_database where datname = current_database())
    and userid in (select oid from pg_roles where rolname in ('authenticator','anon','authenticated'))
    -- The catalog warm-up job (a do block) is not an app call.
    and query !~* '^\s*do\s'
)
select call,
       sum(calls) as calls,
       round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 1) as avg_ms,
       round(max(max_exec_time)::numeric, 0) as worst_ms,
       round(sum(total_exec_time)::numeric, 0) as total_ms,
       round(sum(rows)::numeric / nullif(sum(calls), 0), 1) as rows_per_call,
       round(100.0 * sum(shared_blks_read) / nullif(sum(shared_blks_read + shared_blks_hit), 0), 1) as disk_pct
from s
where call is not null
group by call
order by avg_ms desc nulls last
limit 60;

\echo
\echo '== E. The 25 statements that used the most database time in total =='
select calls, round(mean_exec_time::numeric, 1) as avg_ms, round(max_exec_time::numeric, 0) as worst_ms,
       round(total_exec_time::numeric, 0) as total_ms,
       round(100.0 * shared_blks_read / nullif(shared_blks_read + shared_blks_hit, 0), 1) as disk_pct,
       (select rolname from pg_roles where oid = userid) as role,
       left(regexp_replace(query, '\s+', ' ', 'g'), 160) as query
from pg_stat_statements
where dbid = (select oid from pg_database where datname = current_database())
order by total_exec_time desc
limit 25;

\echo
\echo '== F. Biggest tables and how often they are read from disk =='
select c.relname as table_name,
       pg_size_pretty(pg_total_relation_size(c.oid)) as total_size,
       pg_size_pretty(pg_relation_size(c.oid)) as table_only,
       s.n_live_tup as live_rows, s.n_dead_tup as dead_rows,
       s.seq_scan, s.seq_tup_read, s.idx_scan,
       round(100.0 * io.heap_blks_read / nullif(io.heap_blks_read + io.heap_blks_hit, 0), 1) as disk_pct,
       greatest(s.last_autoanalyze, s.last_analyze)::timestamp(0) as last_analyze
from pg_class c
join pg_stat_user_tables s on s.relid = c.oid
join pg_statio_user_tables io on io.relid = c.oid
where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
order by pg_total_relation_size(c.oid) desc
limit 25;

\echo
\echo '== G. Tables read end to end often (a missing index shows here) =='
select relname as table_name, seq_scan, seq_tup_read,
       round(seq_tup_read::numeric / nullif(seq_scan, 0)) as rows_per_scan, idx_scan, n_live_tup as live_rows
from pg_stat_user_tables
where schemaname = 'public' and seq_scan > 50 and n_live_tup > 5000
order by seq_tup_read desc
limit 20;

\echo
\echo '== H. Large indexes that are never used (cost memory and slow every publish) =='
select s.relname as table_name, s.indexrelname as index_name, s.idx_scan,
       pg_size_pretty(pg_relation_size(s.indexrelid)) as size
from pg_stat_user_indexes s
join pg_index i on i.indexrelid = s.indexrelid
where s.schemaname = 'public' and s.idx_scan = 0 and not i.indisunique and not i.indisprimary
  and pg_relation_size(s.indexrelid) > 10 * 1024 * 1024
order by pg_relation_size(s.indexrelid) desc
limit 20;

\echo
\echo '== I. Catalog releases still stored (each one is a full copy of every card) =='
select r.id, r.status, r.created_at::timestamp(0) as created,
       (select count(*) from public.catalog_raw_dish_cards d where d.release_id = r.id) as dish_cards,
       (select count(*) from public.catalog_raw_venue_cards v where v.release_id = r.id) as stall_cards
from public.catalog_releases r
order by r.created_at desc
limit 10;

\echo
\echo '== J. Memory share of the database: how much of the catalog fits in memory =='
select pg_size_pretty(pg_total_relation_size('public.catalog_raw_dish_cards')) as dish_cards_total,
       pg_size_pretty(pg_total_relation_size('public.catalog_raw_venue_cards')) as stall_cards_total,
       pg_size_pretty(pg_database_size(current_database())) as whole_database,
       current_setting('shared_buffers') as shared_buffers;

\echo
\echo '== K. Connections right now =='
select usename, state, count(*) from pg_stat_activity where datname = current_database() group by 1, 2 order by 1, 2;
