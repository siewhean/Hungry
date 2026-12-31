-- Takes the older updates off again. run.sh undo adds old-defs.sql after this, which puts back what live had.
-- It deletes nobody's data.
drop policy if exists reviews_select_hide_deactivated_anon on public.reviews;
drop function if exists app_private.get_dish_taste_rating_summary(text);
drop function if exists app_private.get_profile_entry_summary(uuid);
drop function if exists app_private.review_dish_display(text);
drop function if exists public.get_public_user_portfolios(uuid);
