-- smoke: supabase/smoke/speed_round5_home_feed.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed audit 2026-12-16, round 5 (thread "Speed up data loading across the Hungry app").
-- The Home feed picks a top dish for each of up to 250 nearby stalls. For that it ran the publication
-- check (dish_is_consumer_publishable_r32, several lookups per dish) on every dish of every stall
-- before sorting, about 3,500 checks for a feed of 10 (0.8 s on the live database, most of the call).
-- The dishes are now sorted first and checked in that order, stopping after 8 that pass. The first
-- one that passes is the same top dish as before, and the score only counts up to 8 dishes
-- (least(count / 8, 1)), so the feed gives the same answer with fewer checks.
-- Rollback: supabase/rollbacks/20261217092000_speed_round5_home_feed.down.sql (restores the saved body).
do $patch$
declare
  v_def text := pg_get_functiondef('public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)'::regprocedure);
  v_start text := E'    left join lateral (\n      select\n        d.id, d.name, d.rating_avg, d.review_count, d.price, d.price_confidence,\n';
  v_end text := ') top_dish on true';
  v_i integer;
  v_j integer;
  v_old text;
  v_new text := $new$    left join lateral (
      -- The stall's dishes in display order, checked for publication in that order and only until 8
      -- pass: the first is the top dish, and the score counts at most 8 dishes.
      select q.id, q.name, q.rating_avg, q.review_count, q.price, q.price_confidence,
        q.approved_image, q.primary_image,
        count(*) over () as eligible_dishes
      from (
        select o.*
        from (
          select
            d.id, d.name, d.rating_avg, d.review_count, d.price, d.price_confidence,
            d.venue_id, d.archived_at, d.merchant_draft, d.menu_approved_for_display,
            d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256,
            di.approved_image,
            public.catalog_display_image_url(
              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
            ) as primary_image
          from public.dishes d
          left join lateral (
            select public.catalog_display_image_url(
              di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
            ) as approved_image
            from public.dish_images di
            where di.dish_id = d.id
              and public.catalog_display_image_url(
                di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
              ) is not null
            order by di.sort_order, di.id
            limit 1
          ) di on true
          where d.venue_id = cv.id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
          order by (di.approved_image is not null) desc,
            (public.catalog_display_image_url(
              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
            ) is not null) desc,
            d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
          offset 0
        ) o
        where public.dish_is_consumer_publishable_r32(
          o.id, o.venue_id, o.archived_at, o.merchant_draft,
          o.menu_approved_for_display, o.menu_rights_status, o.menu_source_url,
          o.canonical_dish_id, o.variant_id, o.image_sha256
        )
        limit 8
      ) q
      limit 1
    ) top_dish on true$new$;
begin
  if strpos(v_def, 'checked for publication in that order') > 0 then
    raise notice 'round 5 already applied';
    return;
  end if;
  v_i := strpos(v_def, v_start);
  v_j := strpos(v_def, v_end);
  if v_i = 0 or v_j = 0 or v_j < v_i
     or strpos(substr(v_def, v_i + 1), v_start) > 0
     or strpos(substr(v_def, v_j + 1), v_end) > 0 then
    raise exception 'get_discovery_feed_by_location is not the expected version; round 5 not applied';
  end if;
  v_old := substr(v_def, v_i, v_j + length(v_end) - v_i);
  if strpos(v_old, 'dish_is_consumer_publishable_r32') = 0 or strpos(v_old, 'count(*) over () as eligible_dishes') = 0 then
    raise exception 'top dish block is not the expected version; round 5 not applied';
  end if;
  -- Keep the body before the change so the rollback can restore it exactly.
  create table if not exists app_private.speed_round5_feed_backup (saved_at timestamptz primary key default now(), definition text not null);
  insert into app_private.speed_round5_feed_backup (definition) values (v_def);
  execute replace(v_def, v_old, v_new);
end
$patch$;
notify pgrst, 'reload schema';
