-- Same numbers as rowstats.sql (rowstats(true)), as ONE plain SELECT: no helper function, so it
-- also runs on a read-only connection (hosted Supabase puts a project in read-only mode when its disk
-- is full). One row per base table: tbl, n (count, -1 = no permission to read), h (order-independent hash).
-- The hash uses to_jsonb(row), whose keys are sorted, so it does not depend on column order (a fresh
-- bootstrap can order columns differently from a project that grew over time).
select
  s.schemaname || '.' || s.tablename as tbl,
  coalesce((xpath('/row/n/text()', s.x))[1]::text::bigint, -1) as n,
  (xpath('/row/h/text()', s.x))[1]::text as h
from (
  select schemaname, tablename,
    case when has_table_privilege(format('%I.%I', schemaname, tablename), 'select')
      then query_to_xml(format(
        'select count(*) as n, coalesce(sum(hashtextextended(to_jsonb(x)::text, 0)), 0)::text as h from %I.%I x',
        schemaname, tablename), false, true, '')
    end as x
  from pg_tables
  where schemaname in ('public', 'app_private', 'auth', 'storage')
) s
order by 1;
