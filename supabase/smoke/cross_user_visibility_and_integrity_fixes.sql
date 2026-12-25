-- Smoke check for 20261216180000_cross_user_visibility_and_integrity_fixes.sql
-- Run against staging: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/smoke/cross_user_visibility_and_integrity_fixes.sql

select has_function_privilege('anon', 'public.catalog_entity_has_whole_hold_r32(text, text)', 'execute') as anon_whole_hold;
select has_function_privilege('anon', 'public.get_profile_entry_summary(uuid)', 'execute') as anon_entry_summary;
select has_function_privilege('anon', 'public.get_portfolio_picks(uuid)', 'execute') as anon_picks;
select has_function_privilege('anon', 'public.get_portfolio_diary(uuid, integer, timestamptz, uuid)', 'execute') as anon_diary;
select has_function_privilege('anon', 'public.get_food_portfolio_stalls(uuid, integer)', 'execute') as anon_stalls;
select has_function_privilege('anon', 'public.get_dish_taste_rating_summary(text)', 'execute') as anon_taste_summary;
select exists(
  select 1 from pg_policies
  where schemaname = 'public' and tablename = 'reviews' and policyname = 'reviews_select_hide_deactivated_anon'
) as has_anon_deactivated_review_policy;
