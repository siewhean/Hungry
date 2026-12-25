-- Smoke verification for 20261218190000_taste_vectors_and_rpc_repair.sql
\set ON_ERROR_STOP on
do $$
declare
  v_score double precision;
begin
  -- 1. Core functions & trigger exist
  assert exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private' and p.proname = 'taste_match_score_l1'
  ), 'taste_match_score_l1 missing';

  assert exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_dish_taste_vectors_batch' and p.provolatile = 'v'
  ), 'get_dish_taste_vectors_batch missing or not volatile';

  assert exists (
    select 1 from pg_trigger where tgname = 'trg_sync_dish_taste_vector_col'
  ), 'trg_sync_dish_taste_vector_col missing';

  -- 2. Rate limits present
  assert exists (
    select 1 from app_private.request_rate_rules where route = 'rpc/get_dish_taste_vectors_batch'
  ), 'rate limit missing for get_dish_taste_vectors_batch';

  -- 3. L1 taste match sanity check: exact match = 1.0, opposite extreme < 0.2
  v_score := app_private.taste_match_score_l1(
    array[8, 9, 2, 7, 8, 9]::double precision[],
    8, 9, 2, 7, 8, 9
  );
  if abs(v_score - 1.0) > 0.001 then
    raise exception 'expected exact match 1.0, got %', v_score;
  end if;

  v_score := app_private.taste_match_score_l1(
    array[0, 10, 0, 10, 10, 10]::double precision[],
    10, 0, 10, 0, 0, 0
  );
  if v_score > 0.1 then
    raise exception 'expected opposite match <= 0.1, got %', v_score;
  end if;
end $$;
