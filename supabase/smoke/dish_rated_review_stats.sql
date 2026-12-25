-- Exercise the deployed definition without changing any stored data.
do $$
declare
  fn text := pg_get_functiondef('app_private.dish_review_stats(text)'::regprocedure);
  stats record;
begin
  if position('r.rating between 1 and 5' in fn) = 0
     or position('review_is_moderation_hidden' in fn) = 0
     or position('distinct on (coalesce(r.user_id::text, r.id::text))' in fn) = 0
     or position('r.created_at desc, r.id desc' in fn) = 0 then
    raise exception 'Dish aggregates must use the latest visible eligible vote per diner';
  end if;

  select * into stats from app_private.dish_review_stats('smoke-dish-that-does-not-exist');
  if stats.review_count is distinct from 0 or stats.rating_avg is distinct from 0 then
    raise exception 'A dish without votes must have zero totals';
  end if;
end;
$$;
