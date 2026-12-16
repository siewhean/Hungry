-- Down migration for 20261216180000_cross_user_visibility_and_integrity_fixes.sql
-- -- expect-row-loss: app_private.request_rate_rules
-- -- down-loses-data: removes only the request_rate_rules rows seeded by 20261216180000

revoke execute on function public.catalog_discovery_candidate_venues_r42(
  text, extensions.geography, double precision, integer, text
) from public, anon;
revoke execute on function public.catalog_entity_has_whole_hold_r32(text, text) from public, anon;
revoke execute on function public.dish_is_consumer_publishable_r32(
  text, text, timestamptz, boolean, boolean, text, text, text, text, text
) from public, anon;
revoke execute on function public.effective_availability_valid_until_r32(
  text, date, text, date
) from public, anon;

drop policy if exists reviews_select_hide_deactivated_anon on public.reviews;

revoke execute on function public.get_profile_entry_summary(uuid) from anon;
revoke execute on function public.get_portfolio_picks(uuid) from anon;
revoke execute on function public.get_portfolio_diary(uuid, integer, timestamptz, uuid) from anon;
revoke execute on function public.get_food_portfolio_stalls(uuid, integer) from anon;
revoke execute on function public.get_dish_taste_rating_summary(text) from anon;

drop function if exists app_private.review_dish_display(text);
drop function if exists app_private.get_profile_entry_summary(uuid);
drop function if exists app_private.get_dish_taste_rating_summary(text);

delete from app_private.request_rate_rules
where route in (
  'rpc/get_profile_entry_summary',
  'rpc/get_portfolio_picks',
  'rpc/get_portfolio_diary',
  'rpc/get_food_portfolio_stalls',
  'rpc/get_dish_taste_rating_summary'
);
