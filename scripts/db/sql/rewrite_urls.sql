-- Replace :old with :new in every text, varchar, json and jsonb column of every table in public and
-- app_private. Run by `move-project.sh rewrite-urls` inside one transaction (psql -1).
-- Triggers are off for the session so a link fix does not touch updated_at, search tables or counters.
set local session_replication_role = replica;

select format(
  'update %I.%I set %I = replace(%I::text, %L, %L)%s where %I::text like %L',
  c.table_schema, c.table_name, c.column_name, c.column_name, :'old', :'new',
  case c.data_type when 'jsonb' then '::jsonb' when 'json' then '::json' else '' end,
  c.column_name, '%' || :'old' || '%'
)
from information_schema.columns c
join pg_tables t on t.schemaname = c.table_schema and t.tablename = c.table_name
where c.table_schema in ('public', 'app_private')
  and c.data_type in ('text', 'character varying', 'json', 'jsonb')
  and c.is_generated = 'NEVER'
order by c.table_schema, c.table_name, c.ordinal_position
\gexec
