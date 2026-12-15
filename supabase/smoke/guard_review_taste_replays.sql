begin;
do $smoke$
declare
  test_user uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  test_dish text;
  older_review uuid := gen_random_uuid();
  latest_review uuid := gen_random_uuid();
  another_users_review uuid := gen_random_uuid();
  current_rating public.dish_taste_ratings%rowtype;
begin
  select id into test_dish from public.dishes order by id limit 1;
  if test_dish is null then raise exception 'taste-replay smoke requires one seeded dish'; end if;
  if has_function_privilege('anon', 'public.submit_dish_taste_rating(text,jsonb,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.submit_dish_taste_rating(text,jsonb,uuid)', 'EXECUTE') then
    raise exception 'unexpected taste vote grants';
  end if;

  insert into public.user_profiles (id, display_name)
  values (test_user, 'Taste audit fixture'), (other_user, 'Taste audit second fixture');
  insert into public.reviews (id, user_id, dish_id, rating, text, created_at) values
    (older_review, test_user, test_dish, 4, 'First fixture review', now() - interval '2 hours'),
    (latest_review, test_user, test_dish, 4, 'Later fixture review', now() - interval '1 hour'),
    (another_users_review, other_user, test_dish, 4, 'Different reviewer', now());
  perform set_config('request.jwt.claim.sub', test_user::text, true);

  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 2}', older_review);
  if exists (select 1 from public.dish_taste_ratings where user_id = test_user and dish_id = test_dish) then
    raise exception 'superseded review wrote a vote even without a prior rating';
  end if;
  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 8}', latest_review);
  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 2}', older_review);
  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 2}', another_users_review);
  select * into strict current_rating from public.dish_taste_ratings where user_id = test_user and dish_id = test_dish;
  if current_rating.review_id is distinct from latest_review or current_rating.spicy is distinct from 8 then
    raise exception 'latest vote overwritten by an older or unowned review';
  end if;

  delete from public.reviews where id = latest_review;
  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 3}', latest_review);
  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 2}', older_review);
  select * into strict current_rating from public.dish_taste_ratings where user_id = test_user and dish_id = test_dish;
  if current_rating.review_id is not null or current_rating.spicy is distinct from 8 then
    raise exception 'an obsolete retry rewrote the existing diner observation';
  end if;

  perform set_config('request.jwt.claim.sub', other_user::text, true);
  perform public.submit_dish_taste_rating(test_dish, '{"rich": 5}');
  if not exists (select 1 from public.dish_taste_ratings where user_id = other_user and dish_id = test_dish and rich = 5) then
    raise exception 'existing standalone vote path was disabled';
  end if;

  delete from public.dish_taste_ratings where user_id = other_user and dish_id = test_dish;
  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 7}', another_users_review);
  select * into strict current_rating from public.dish_taste_ratings where user_id = other_user and dish_id = test_dish;
  if current_rating.review_id is distinct from another_users_review or current_rating.spicy is distinct from 7 then
    raise exception 'linked vote fixture failed to establish the replay scenario';
  end if;
  perform public.submit_dish_taste_rating(test_dish, '{"rich": 6}');
  perform public.submit_dish_taste_rating(test_dish, '{"spicy": 7}', another_users_review);
  select * into strict current_rating from public.dish_taste_ratings where user_id = other_user and dish_id = test_dish;
  if current_rating.review_id is not null or current_rating.spicy is not null
    or current_rating.rich is distinct from 6 then
    raise exception 'linked replay overwrote a later standalone observation';
  end if;
end;
$smoke$;
rollback;
