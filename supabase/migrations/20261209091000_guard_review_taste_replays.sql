-- smoke: supabase/smoke/guard_review_taste_replays.sql
-- Keep the existing RPC signature for deployed callers.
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
  v_review_created_at timestamptz;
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

  -- Serialize writes for one diner/dish before checking the review version. A delayed
  -- retry must see an already-committed newer write from another device.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('review-taste:' || v_user::text || ':' || p_dish_id, 0)
  );
  if p_review_id is not null then
    select r.id, r.created_at into v_review, v_review_created_at
    from public.reviews r
    where r.id = p_review_id and r.user_id = v_user and r.dish_id = p_dish_id
    for key share;

    -- Missing and superseded reviews are terminal no-ops. The offline queue can acknowledge
    -- them without retrying or submitting a standalone rating. Keep legitimate standalone calls.
    if not found or exists (
      select 1 from public.reviews r
      where r.user_id = v_user and r.dish_id = p_dish_id
        and (r.created_at, r.id) > (v_review_created_at, v_review)
    ) or exists (
      select 1 from public.dish_taste_ratings t
      where t.user_id = v_user and t.dish_id = p_dish_id
        and t.review_id is distinct from v_review and t.updated_at > v_review_created_at
    ) then
      return;
    end if;
  end if;

  insert into public.dish_taste_ratings as t (
    user_id, dish_id, review_id, sweet, spicy, sour, salty, rich, aromatic, updated_at
  ) values (
    v_user, p_dish_id, v_review, v_sweet, v_spicy, v_sour, v_salty, v_rich, v_aromatic, clock_timestamp()
  )
  on conflict (user_id, dish_id) do update set
    -- A standalone vote supersedes the old review link as well as the axes.
    review_id = excluded.review_id,
    sweet = excluded.sweet,
    spicy = excluded.spicy,
    sour = excluded.sour,
    salty = excluded.salty,
    rich = excluded.rich,
    aromatic = excluded.aromatic,
    updated_at = excluded.updated_at;
end;
$$;
