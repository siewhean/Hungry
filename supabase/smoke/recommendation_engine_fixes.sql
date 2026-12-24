-- Smoke verification for 20261214091000_recommendation_engine_fixes.sql
do $$
begin
  assert exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'upsert_user_taste_vector'
  ), 'upsert_user_taste_vector RPC missing';

  assert exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'decide_for_me_candidates' and p.provolatile = 'v'
  ), 'decide_for_me_candidates RPC missing or not VOLATILE';
end $$;
