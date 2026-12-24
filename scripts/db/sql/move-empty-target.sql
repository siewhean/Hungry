DO $move_guard$
DECLARE
  target record;
  has_rows boolean;
BEGIN
  FOR target IN
    SELECT n.nspname AS schema_name, c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p')
      AND (
        (n.nspname IN ('public', 'app_private') AND NOT EXISTS (
          SELECT 1 FROM pg_depend d
          WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
        ))
        OR (n.nspname = 'auth' AND c.relname IN ('users', 'identities'))
      )
    ORDER BY n.nspname, c.relname
  LOOP
    EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE', target.schema_name, target.table_name);
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I)', target.schema_name, target.table_name) INTO has_rows;
    IF has_rows THEN
      RAISE EXCEPTION 'move destination must be empty: %.% contains rows', target.schema_name, target.table_name;
    END IF;
  END LOOP;
END
$move_guard$;

SET LOCAL session_replication_role = replica;
