-- down-loses-data: removes only this migration's rate-limit rule; no user or dish taste data is deleted.
-- Rollback for 20261218190000_taste_vectors_and_rpc_repair.sql

drop trigger if exists trg_sync_dish_taste_vector_col on public.dish_taste_vectors;
drop function if exists app_private.sync_dish_taste_vector_col();
drop function if exists app_private.backfill_null_dish_taste_vectors(integer);
drop function if exists public.get_dish_taste_vectors_batch(text[]);
drop function if exists public.dishes_needing_taste_tags(integer, text, text[]);
drop function if exists app_private.taste_match_score_l1(double precision[], numeric, numeric, numeric, numeric, numeric, numeric);

delete from app_private.request_rate_rules
where route = 'rpc/get_dish_taste_vectors_batch';

notify pgrst, 'reload schema';
