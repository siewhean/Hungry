-- Taste picks rank by taste, skip everything a diner may not see, and still fill the limit.
-- Fixtures stand at sea, away from every real stall, and are rolled back.
begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-trf-building', 'Smoke TRF Building', 'hawker_centre', 1.1500, 103.5000);
insert into public.venues (id, building_id, name, floor, operating_hours, latitude, longitude, operating_status)
values
  ('smoke-trf-open', 'smoke-trf-building', 'Smoke TRF Open Stall', '1', '09:00-17:00', 1.1500, 103.5000, 'open_permanently'),
  ('smoke-trf-shut', 'smoke-trf-building', 'Smoke TRF Shut Stall', '1', '09:00-17:00', 1.1500, 103.5000, 'closed_permanently'),
  ('smoke-trf-excl', 'smoke-trf-building', 'Smoke TRF Excluded Stall', '1', '09:00-17:00', 1.1500, 103.5000, 'open_permanently');
insert into app_private.catalog_excluded_venues (venue_id, reason) values ('smoke-trf-excl', 'manual');

insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status, archived_at
)
values
  ('smoke-trf-near', 'smoke-trf-open', 'smoke-trf-building', 'Smoke Mala Bowl', 5, 0, 0, 0, '{}', true, 'merchant_owned', null),
  ('smoke-trf-far', 'smoke-trf-open', 'smoke-trf-building', 'Smoke Plain Congee', 5, 0, 0, 0, '{}', true, 'merchant_owned', null),
  ('smoke-trf-untagged', 'smoke-trf-open', 'smoke-trf-building', 'Smoke Untagged', 5, 0, 0, 0, '{}', true, 'merchant_owned', null),
  ('smoke-trf-held', 'smoke-trf-open', 'smoke-trf-building', 'Smoke Held', 5, 5, 9, 0, '{}', true, 'merchant_owned', null),
  ('smoke-trf-gone', 'smoke-trf-open', 'smoke-trf-building', 'Smoke Archived', 5, 5, 9, 0, '{}', true, 'merchant_owned', now()),
  ('smoke-trf-unapproved', 'smoke-trf-open', 'smoke-trf-building', 'Smoke Unapproved', 5, 5, 9, 0, '{}', false, 'unverified', null),
  ('smoke-trf-closed', 'smoke-trf-shut', 'smoke-trf-building', 'Smoke Closed', 5, 5, 9, 0, '{}', true, 'merchant_owned', null),
  ('smoke-trf-excluded', 'smoke-trf-excl', 'smoke-trf-building', 'Smoke Excluded', 5, 5, 9, 0, '{}', true, 'merchant_owned', null);
insert into public.catalog_item_publication_holds (entity_type, entity_id, reason)
values ('dish', 'smoke-trf-held', 'smoke');

insert into public.dish_taste_vectors (dish_id, sweet, spicy, sour, salty, rich, aromatic, confidence, source)
select
  d.id,
  case d.id when 'smoke-trf-far' then 5 else 2 end,
  case d.id when 'smoke-trf-far' then 0 else 9 end,
  3, 7, 7, 8, 0.9,
  case d.id when 'smoke-trf-untagged' then 'default' else 'smoke' end
from public.dishes d
where d.id like 'smoke-trf-%'
on conflict (dish_id) do update
set sweet = excluded.sweet, spicy = excluded.spicy, sour = excluded.sour, salty = excluded.salty,
  rich = excluded.rich, aromatic = excluded.aromatic, confidence = excluded.confidence, source = excluded.source;

create function pg_temp.picks(p_limit integer, p_query text, p_exclude text[]) returns text language sql as $$
  select coalesce(string_agg(r.dish_id, ',' order by r.position), '')
  from public.get_taste_recommendations(
    'home', array[2, 9, 3, 7, 7, 8]::double precision[], '{}', p_query, 1.15, 103.5, 200, p_exclude, p_limit
  ) with ordinality as r(
    dish_id, match_score, match_percent, match_reason, is_serendipitous, venue_id, building_id,
    venue_name, unit_number, floor, name, image_url, blurhash, distance_meters, rating, review_count,
    price, price_range, food_type, taste_tags, taste_vector, dietary_flags, latitude, longitude, position
  )
$$;

-- As a guest, whose row security applies.
set local role anon;
do $$
begin
  if pg_temp.picks(10, null, '{}') <> 'smoke-trf-near,smoke-trf-far' then
    raise exception 'wrong picks or order: %', pg_temp.picks(10, null, '{}');
  end if;
  -- Four hidden dishes outrank this one; they must not use up the limit.
  if pg_temp.picks(1, null, '{}') <> 'smoke-trf-near' then
    raise exception 'hidden dishes used up the limit: %', pg_temp.picks(1, null, '{}');
  end if;
  if pg_temp.picks(10, 'congee', '{}') <> 'smoke-trf-far' then
    raise exception 'the typed words are ignored: %', pg_temp.picks(10, 'congee', '{}');
  end if;
  if pg_temp.picks(10, null, array['smoke-trf-near']) <> 'smoke-trf-far' then
    raise exception 'an excluded dish came back: %', pg_temp.picks(10, null, array['smoke-trf-near']);
  end if;
  if not exists (
    select 1 from public.get_taste_recommendations(
      'home', array[2, 9, 3, 7, 7, 8]::double precision[], '{}', null, 1.15, 103.5, 200, '{}', 1
    )
    where venue_name = 'Smoke TRF Open Stall' and match_reason = 'Spicy profile match'
      and distance_meters = 0 and (taste_vector ->> 'spicy')::numeric = 9
  ) then
    raise exception 'the pick lost its card fields';
  end if;
end;
$$;
reset role;

-- 60 better matches that are on hold, and one dish that is the same as smoke-trf-near plus a photo.
insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status,
  image_url, media_approved_for_display, media_rights_status
)
select
  'smoke-trf-hold-' || n, 'smoke-trf-open', 'smoke-trf-building', 'Smoke Held ' || n, 5, 5, 9, 0, '{}'::text[], true,
  'merchant_owned', null, false, 'unverified'
from generate_series(1, 60) n
union all
select
  'smoke-trf-photo', 'smoke-trf-open', 'smoke-trf-building', 'Smoke Mala Bowl Photo', 5, 0, 0, 0, '{}'::text[], true,
  'merchant_owned', 'https://example.com/smoke.jpg', true, 'merchant_owned';
insert into public.catalog_item_publication_holds (entity_type, entity_id, reason)
select 'dish', 'smoke-trf-hold-' || n, 'smoke' from generate_series(1, 60) n;
insert into public.dish_taste_vectors (dish_id, sweet, spicy, sour, salty, rich, aromatic, confidence, source)
select d.id, 2, 9, 3, 7, 7, 8, 0.9, 'smoke'
from public.dishes d
where d.id like 'smoke-trf-hold-%' or d.id = 'smoke-trf-photo'
on conflict (dish_id) do update
set sweet = excluded.sweet, spicy = excluded.spicy, sour = excluded.sour, salty = excluded.salty,
  rich = excluded.rich, aromatic = excluded.aromatic, confidence = excluded.confidence, source = excluded.source;

set local role anon;
do $$
begin
  -- The first 22 ranked dishes are all on hold, so it has to look further.
  if pg_temp.picks(1, null, '{}') <> 'smoke-trf-photo' then
    raise exception 'stopped at the dishes on hold, or ignored the photo: %', pg_temp.picks(1, null, '{}');
  end if;
  if pg_temp.picks(2, null, '{}') <> 'smoke-trf-photo,smoke-trf-near' then
    raise exception 'the photo changed more than its own place: %', pg_temp.picks(2, null, '{}');
  end if;
end;
$$;
reset role;

do $$
begin
  if (select prosecdef from pg_proc where oid = 'public.get_taste_recommendations(text,double precision[],text[],text,double precision,double precision,integer,text[],integer)'::regprocedure) then
    raise exception 'get_taste_recommendations must read dishes as the caller';
  end if;
end;
$$;

rollback;
