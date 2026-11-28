create or replace function app_private.dish_review_stats(p_dish_id text)
returns table (review_count integer, rating_avg numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    count(*)::int,
    coalesce(round(avg(latest.rating)::numeric, 2), 0)
  from (
    select distinct on (coalesce(r.user_id::text, r.id::text))
      r.rating
    from public.reviews r
    where r.dish_id = p_dish_id
      and not app_private.review_is_moderation_hidden(r.id)
    order by coalesce(r.user_id::text, r.id::text), r.created_at desc, r.id desc
  ) latest;
$$;

with affected as (
  select distinct r.dish_id
  from public.reviews r
  where r.rating is null or r.rating < 1
), totals as (
  select affected.dish_id, s.review_count, s.rating_avg
  from affected
  cross join lateral app_private.dish_review_stats(affected.dish_id) s
)
update public.dishes d
set review_count = totals.review_count,
    rating_avg = totals.rating_avg
from totals
where totals.dish_id = d.id
  and (d.review_count, d.rating_avg) is distinct from (totals.review_count, totals.rating_avg);
