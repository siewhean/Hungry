-- Takes the older updates off again. run.sh undo adds old-defs.sql after this, which puts back what live had.
-- Taste groups and suggestion records saved in the meantime are deleted with their tables.
drop view if exists app_private.recommendation_kpi_daily;
drop trigger if exists trg_sync_dish_taste_vector_col on public.dish_taste_vectors;
drop function if exists app_private.sync_dish_taste_vector_col();
drop policy if exists reviews_select_hide_deactivated_anon on public.reviews;
drop policy if exists catalog_corrections_reporter_read on public.catalog_corrections;
drop function if exists app_private.backfill_null_dish_taste_vectors(integer);
drop function if exists app_private.get_dish_taste_rating_summary(text);
drop function if exists app_private.get_profile_entry_summary(uuid);
drop function if exists app_private.review_dish_display(text);
drop function if exists app_private.taste_match_score_l1(double precision[],numeric,numeric,numeric,numeric,numeric,numeric);
drop function if exists public.dishes_needing_taste_tags(integer,text,text[]);
drop function if exists public.get_dish_taste_vectors_batch(text[]);
drop function if exists public.get_public_user_portfolios(uuid);
drop function if exists public.record_recommendation_events_batch(jsonb);
drop function if exists public.upsert_user_taste_clusters(jsonb);
drop table if exists public.recommendation_events;
drop table if exists public.user_taste_clusters;
