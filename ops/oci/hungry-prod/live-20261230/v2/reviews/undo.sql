-- Undo 20261229090000_review_feed_sort_and_following: drops the two functions, the index and their
-- rate rules. Nothing people wrote is touched, and the app falls back to what it has loaded.
-- expect-row-loss: app_private.request_rate_rules
-- down-loses-data: only the two rate rules, which the migration writes again

delete from app_private.request_rate_rules
where route in ('rpc/get_review_feed_sorted', 'rpc/get_dish_rating_bars');

drop function if exists public.get_review_feed_sorted(
  text, text, text, text, text, integer, boolean, boolean, double precision, double precision,
  integer, integer, integer
);
drop function if exists public.get_dish_rating_bars(text);
drop index if exists public.idx_reviews_helpful_created;

notify pgrst, 'reload schema';

delete from supabase_migrations.schema_migrations where version = '20261229090000';
