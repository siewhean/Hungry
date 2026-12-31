-- Smoke for 20261224120000_taste_event_vector_search_path.sql: the function can see the vector type.
\set ON_ERROR_STOP on
do $$
begin
  assert (
    select p.proconfig @> array['search_path=public, extensions']
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private' and p.proname = 'record_taste_interaction_event'
  ), 'record_taste_interaction_event must search public and extensions';
end $$;
