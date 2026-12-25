-- down-loses-data: removes newly added recommendation RPCs and rate-limit rules from this migration
-- Rollback for 20261214091000_recommendation_engine_fixes.sql

drop function if exists app_private.apply_dish_taste_rating_shrinkage(numeric);
drop function if exists public.decide_for_me_candidates(
  double precision,
  double precision,
  integer,
  text[],
  numeric,
  text[],
  integer
);
drop function if exists public.upsert_user_taste_vector(
  numeric, numeric, numeric, numeric, numeric, numeric
);

delete from app_private.request_rate_rules
where route in ('rpc/upsert_user_taste_vector', 'rpc/decide_for_me_candidates');
