-- Restore the prior write policy without changing existing rating rows.
create or replace function public.submit_dish_taste_rating(
  p_dish_id text,
  p_rating jsonb,
  p_review_id uuid default null
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_review uuid;
  v_sweet numeric;
  v_spicy numeric;
  v_sour numeric;
  v_salty numeric;
  v_rich numeric;
  v_aromatic numeric;
begin
  if v_user is null then
    raise exception 'sign in to rate a dish' using errcode = '42501';
  end if;
  if p_rating is null or jsonb_typeof(p_rating) <> 'object' then
    raise exception 'rating must be an object' using errcode = '22023';
  end if;

  v_sweet := round((p_rating ->> 'sweet')::numeric, 1);
  v_spicy := round((p_rating ->> 'spicy')::numeric, 1);
  v_sour := round((p_rating ->> 'sour')::numeric, 1);
  v_salty := round((p_rating ->> 'salty')::numeric, 1);
  v_rich := round((p_rating ->> 'rich')::numeric, 1);
  v_aromatic := round((p_rating ->> 'aromatic')::numeric, 1);

  -- Only link a review the caller wrote for this dish.
  if p_review_id is not null then
    select r.id into v_review
    from public.reviews r
    where r.id = p_review_id and r.user_id = v_user and r.dish_id = p_dish_id;
  end if;

  insert into public.dish_taste_ratings as t (
    user_id, dish_id, review_id, sweet, spicy, sour, salty, rich, aromatic
  ) values (
    v_user, p_dish_id, v_review, v_sweet, v_spicy, v_sour, v_salty, v_rich, v_aromatic
  )
  on conflict (user_id, dish_id) do update set
    review_id = coalesce(excluded.review_id, t.review_id),
    sweet = excluded.sweet,
    spicy = excluded.spicy,
    sour = excluded.sour,
    salty = excluded.salty,
    rich = excluded.rich,
    aromatic = excluded.aromatic,
    updated_at = now();
end;
$$;
