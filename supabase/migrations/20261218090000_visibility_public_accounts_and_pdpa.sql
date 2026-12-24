-- smoke: supabase/smoke/visibility_public_accounts_and_pdpa.sql
-- Rollback: supabase/rollbacks/20261218090000_visibility_public_accounts_and_pdpa.down.sql
-- no-rehearsal: authored offline in local workspace; apply & rehearse against live/staging DB with owner go-ahead.

-- 1. Grant anon EXECUTE on app_private portfolio helpers invoked by security-invoker public RPCs.
grant execute on function app_private.get_portfolio_picks(uuid) to anon, authenticated, service_role;
grant execute on function app_private.get_portfolio_diary(uuid, integer, timestamptz, uuid) to anon, authenticated, service_role;
grant execute on function app_private.get_food_portfolio_stalls(uuid, integer) to anon, authenticated, service_role;

-- 2. Enforce public accounts across privacy_settings and cross-user profile/review/handle readers
--    (while preserving per-post 'private' ("Only me") diary isolation, deactivation hiding, and blocks).
alter table public.privacy_settings
  alter column account_visibility set default 'public';

update public.privacy_settings
set account_visibility = 'public',
    updated_at = now()
where account_visibility <> 'public';

create or replace function app_private.can_read_author_content(p_author_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_author_id is not null
    and (
      auth.uid() = p_author_id
      or (
        not app_private.account_is_deactivated(p_author_id)
        and (
          auth.uid() is null
          or not public.app_user_block_exists(auth.uid(), p_author_id)
        )
      )
    );
$$;

revoke all on function app_private.can_read_author_content(uuid) from public;
grant execute on function app_private.can_read_author_content(uuid) to anon, authenticated, service_role;

create or replace function app_private.get_profile_card(p_user_id uuid)
returns table (
  id uuid,
  display_name text,
  avatar_url text,
  is_private boolean,
  can_view_content boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    up.id,
    up.display_name,
    up.avatar_url,
    false as is_private,
    app_private.can_read_author_content(up.id) as can_view_content
  from public.user_profiles up
  where up.id = p_user_id
    and (
      auth.uid() is null
      or up.id = auth.uid()
      or not app_private.app_user_block_exists(auth.uid(), up.id)
    );
$$;

revoke all on function app_private.get_profile_card(uuid) from public, anon, authenticated;
grant execute on function app_private.get_profile_card(uuid) to anon, authenticated, service_role;

-- 3. Reconcile speed_round5 pre-sort limit 8 with sold_out deprioritization and featured priority
--    in public.get_discovery_feed_by_location.
do $patch$
declare
  v_def text := pg_get_functiondef('public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)'::regprocedure);
  v_old_order text := E'          order by (di.approved_image is not null) desc,\n            (public.catalog_display_image_url(\n              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url\n            ) is not null) desc,\n            d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id';
  v_new_order text := E'          order by (''sold_out'' = any(coalesce(d.availability_flags, ''{}''::text[]))) asc,\n            (di.approved_image is not null) desc,\n            (public.catalog_display_image_url(\n              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url\n            ) is not null) desc,\n            (''featured'' = any(coalesce(d.availability_flags, ''{}''::text[]))) desc,\n            d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id';
  v_cols_old text := E'            d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256,';
  v_cols_new text := E'            d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256, d.availability_flags,';
begin
  if strpos(v_def, 'checked for publication in that order') > 0 and strpos(v_def, 'sold_out') = 0 then
    v_def := replace(v_def, v_cols_old, v_cols_new);
    v_def := replace(v_def, v_old_order, v_new_order);
    execute v_def;
  end if;
end
$patch$;

-- 4. Exclude deactivated authors from dish rating aggregates.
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
      and r.rating between 1 and 5
      and not app_private.review_is_moderation_hidden(r.id)
      and (r.user_id is null or not app_private.account_is_deactivated(r.user_id))
    order by coalesce(r.user_id::text, r.id::text), r.created_at desc, r.id desc
  ) latest;
$$;

revoke all on function app_private.dish_review_stats(text) from public, anon, authenticated;
grant execute on function app_private.dish_review_stats(text) to authenticated, service_role;

-- 5. Exclude moderation-hidden reviews from profile entry summary counts.
create or replace function app_private.get_profile_entry_summary(p_user_id uuid)
returns table (entry_count bigint, has_public boolean)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with gate as (
    select app_private.can_read_author_content(p_user_id) as readable
  ),
  entries as (
    select
      r.id as entry_id,
      (
        r.rating is not null
        or length(btrim(r.text)) > 0
        or exists (select 1 from public.review_photos rp where rp.review_id = r.id)
      ) as public_entry
    from public.reviews r
    cross join gate g
    where g.readable
      and r.user_id = p_user_id
      and not app_private.review_is_moderation_hidden(r.id)

    union all

    select coalesce(p.review_id, p.id), p.visibility = 'public'
    from public.posts p
    cross join gate g
    where g.readable
      and p.author_id = p_user_id
      and p.deleted_at is null
      and p.status = 'published'
      and (p.author_id = auth.uid() or p.visibility = 'public')
      and not exists (
        select 1 from public.post_moderation_states pms
        where pms.post_id = p.id and pms.state in ('hidden', 'removed')
      )
  )
  select
    case when (select readable from gate) then count(distinct entry_id) else 0::bigint end,
    case when (select readable from gate) then coalesce(bool_or(public_entry), false) else false end
  from entries;
$$;

revoke all on function app_private.get_profile_entry_summary(uuid) from public;
grant execute on function app_private.get_profile_entry_summary(uuid) to anon, authenticated, service_role;

-- 6. Allow approved followers to open followers_only lists in get_public_portfolio,
--    and enforce catalog publication/media provenance/whole-hold gates.
create or replace function public.get_public_portfolio(p_portfolio_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'owner_id', p.owner_id,
    'name', p.name,
    'description', p.description,
    'type', p.type,
    'visibility', p.visibility,
    'owner_display_name', up.display_name,
    'updated_at', p.updated_at,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'item_type', i.item_type,
          'dish_id', i.dish_id,
          'stall_id', coalesce(i.stall_id, d.venue_id),
          'name', coalesce(d.name, v.name),
          'stall_name', coalesce(dv.name, v.name),
          'price', d.price,
          'score', i.score,
          'public_notes', i.public_notes,
          'image_url', public.catalog_display_image_url(
            d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
          ),
          'map_query', nullif(concat_ws(', ',
            coalesce(dv.name, v.name),
            coalesce(dv.unit_number, v.unit_number),
            b.name,
            coalesce(dv.address, v.address, b.address),
            'Singapore ' || coalesce(dv.postal_code, v.postal_code, b.postal_code)
          ), '')
        )
        order by i.position, i.created_at
      )
      from public.portfolio_items i
      left join public.dishes d
        on d.id = i.dish_id
        and d.archived_at is null
        and not d.merchant_draft
        and not public.catalog_entity_has_whole_hold_r32('dish', d.id)
        and public.catalog_menu_is_displayable(
          d.menu_approved_for_display,
          d.menu_rights_status,
          d.menu_source_url
        )
      left join public.venues dv
        on dv.id = d.venue_id
        and not public.catalog_entity_has_whole_hold_r32('venue', dv.id)
      left join public.venues v
        on v.id = i.stall_id
        and not public.catalog_entity_has_whole_hold_r32('venue', v.id)
      left join public.buildings b on b.id = coalesce(dv.building_id, v.building_id)
      where i.portfolio_id = p.id
        and (i.dish_id is null or (d.id is not null and dv.id is not null))
        and (i.stall_id is null or i.dish_id is not null or v.id is not null)
    ), '[]'::jsonb)
  )
  from public.portfolios p
  left join public.user_profiles up on up.id = p.owner_id
  where p.id = p_portfolio_id
    and not app_private.account_is_deactivated(p.owner_id)
    and (
      p.visibility = 'public'
      or p.owner_id = auth.uid()
      or (
        p.visibility = 'followers_only'
        and auth.uid() is not null
        and exists (
          select 1 from public.follows f
          where f.follower_id = auth.uid()
            and f.followee_id = p.owner_id
            and f.status = 'approved'
        )
      )
    )
    and (
      auth.uid() is null
      or p.owner_id = auth.uid()
      or not app_private.app_user_block_exists(auth.uid(), p.owner_id)
    );
$$;

-- 7. Enforce catalog_display_image_url, archived_at, and whole-hold checks in get_following_dish_feed.
create or replace function app_private.get_following_dish_feed(
  p_limit integer default 20,
  p_cursor_published_at timestamptz default null,
  p_cursor_post_id uuid default null
)
returns table (
  id uuid,
  author_id uuid,
  venue_id text,
  building_id text,
  dish_id text,
  visibility text,
  caption text,
  generated_content jsonb,
  like_count integer,
  comment_count integer,
  save_count integer,
  share_count integer,
  published_at timestamptz,
  created_at timestamptz,
  media jsonb,
  author_display_name text,
  author_avatar_url text,
  venue_name text,
  venue_unit_number text,
  venue_building_id text,
  building_name text,
  dish_name text,
  dish_price numeric,
  dish_rating numeric,
  dish_image_url text,
  viewer_has_liked boolean,
  viewer_has_saved boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with feed as (
    select p.*
    from public.follows f
    join public.posts p on p.author_id = f.followee_id
    where auth.uid() is not null
      and f.follower_id = auth.uid()
      and f.status = 'approved'
      and p.status = 'published'
      and p.deleted_at is null
      and p.published_at is not null
      and not exists (
        select 1 from public.post_moderation_states pms
        where pms.post_id = p.id and pms.state in ('hidden', 'removed')
      )
      and not exists (
        select 1 from public.hidden_posts hp
        where hp.viewer_id = auth.uid() and hp.post_id = p.id
      )
      and app_private.can_read_post(p.id)
      and (
        p_cursor_published_at is null
        or p.published_at < p_cursor_published_at
        or (p.published_at = p_cursor_published_at and p_cursor_post_id is not null and p.id < p_cursor_post_id)
      )
    order by p.published_at desc, p.id desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select
    p.id,
    p.author_id,
    p.venue_id,
    coalesce(p.building_id, v.building_id, d.building_id) as building_id,
    p.dish_id,
    p.visibility,
    p.caption,
    p.generated_content,
    p.like_count,
    p.comment_count,
    p.save_count,
    p.share_count,
    p.published_at,
    p.created_at,
    coalesce(media_items.media, '[]'::jsonb) as media,
    up.display_name as author_display_name,
    up.avatar_url as author_avatar_url,
    v.name as venue_name,
    v.unit_number as venue_unit_number,
    v.building_id as venue_building_id,
    b.name as building_name,
    d.name as dish_name,
    d.price as dish_price,
    d.rating_avg as dish_rating,
    case
      when d.id is not null
        and d.archived_at is null
        and not d.merchant_draft
        and not public.catalog_entity_has_whole_hold_r32('dish', d.id)
      then public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      )
    end as dish_image_url,
    exists (
      select 1 from public.post_likes pl where pl.post_id = p.id and pl.user_id = auth.uid()
    ) as viewer_has_liked,
    exists (
      select 1 from public.post_saves ps where ps.post_id = p.id and ps.user_id = auth.uid()
    ) as viewer_has_saved
  from feed p
  left join public.user_profiles up on up.id = p.author_id
  left join public.venues v on v.id = p.venue_id
  left join public.dishes d on d.id = p.dish_id
  left join public.buildings b on b.id = coalesce(p.building_id, v.building_id, d.building_id)
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'id', pm.id,
        'post_id', pm.post_id,
        'media_type', pm.media_type,
        'storage_bucket', pm.storage_bucket,
        'storage_path', pm.storage_path,
        'public_url', pm.public_url,
        'sort_order', pm.sort_order
      )
      order by pm.sort_order, pm.id
    ) as media
    from public.post_media pm
    where pm.post_id = p.id
  ) media_items on true
  order by p.published_at desc, p.id desc;
$$;

-- 8. Filter catalog_raw_venue_card_without_drafts by catalog_menu_is_displayable.
create or replace function app_private.catalog_raw_venue_card_without_drafts()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_catalog
as $$
begin
  if not exists (
    select 1 from public.dishes d
    where d.venue_id = new.id
      and (
        d.merchant_draft
        or d.archived_at is not null
        or not public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      )
  ) then
    return new;
  end if;

  select coalesce(count(*)::integer, 0), min(d.price)
  into new.menu_count, new.min_price
  from public.dishes d
  where d.venue_id = new.id
    and not d.merchant_draft
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url);

  select coalesce(array_remove(array_agg(distinct tag), null), '{}')
  into new.cuisine_tags
  from public.dishes d
  left join lateral unnest(d.cuisine_tags) tag on true
  where d.venue_id = new.id
    and not d.merchant_draft
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url);

  select coalesce(array_agg(distinct dfl.slug order by dfl.slug), '{}')
  into new.dietary_flags
  from public.dishes d
  join public.dish_dietary_flags ddf on ddf.dish_id = d.id
  join public.dietary_flags dfl on dfl.id = ddf.dietary_flag_id
  where d.venue_id = new.id
    and not d.merchant_draft
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url);

  if exists (
    select 1 from public.dishes d
    where d.id = new.representative_dish ->> 'id'
      and (
        d.merchant_draft
        or d.archived_at is not null
        or not public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      )
  ) then
    select
      jsonb_build_object(
        'id', d.id,
        'name', d.name,
        'image_url', public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ),
        'price', d.price,
        'verification_status', case
          when d.menu_approved_for_display and d.media_approved_for_display then 'approved'
          when d.source_confidence >= 0.85 then 'verified'
          else 'raw'
        end
      ),
      coalesce(d.rating_avg, 0),
      coalesce(d.review_count, 0)
    into new.representative_dish, new.quality_rating, new.quality_review_count
    from public.dishes d
    where d.venue_id = new.id
      and not d.merchant_draft
      and d.archived_at is null
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
    order by d.rating_avg desc nulls last, d.review_count desc nulls last, d.id
    limit 1;
    if not found then
      new.representative_dish := null;
      new.quality_rating := 0;
      new.quality_review_count := 0;
    end if;
  end if;

  return new;
end;
$$;

-- 9. Sync merchant_outlets.closed_until, temporary_closure, logo_url clears, and cuisine_tags clears to venues.
create or replace function app_private.sync_merchant_outlet_to_venue()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_closure_text text := nullif(trim(coalesce(new.temporary_closure, '')), '');
  v_closed_until_notice text := case
    when new.closed_until is not null and new.closed_until > now() then
      case
        when new.closed_until <=
          ((date_trunc('day', now() at time zone 'Asia/Singapore') + interval '1 day') at time zone 'Asia/Singapore')
          then 'Closed today'
        else 'Reopens ' || to_char(new.closed_until at time zone 'Asia/Singapore', 'FMDD Mon')
      end
    else null
  end;
  v_effective_closure text := coalesce(v_closed_until_notice, v_closure_text);
  v_closure_changed boolean := (new.temporary_closure is distinct from old.temporary_closure)
    or (new.closed_until is distinct from old.closed_until);
  v_name text := nullif(trim(coalesce(new.name, '')), '');
  v_address text := nullif(trim(coalesce(new.address, '')), '');
  v_postal text := nullif(trim(coalesce(new.postal_code, '')), '');
  v_home_based boolean := new.business_type = 'home_based';
  v_hidden boolean := new.business_type = 'home_based' and new.location_privacy = 'hidden';
  v_pin_changed boolean := (new.latitude, new.longitude) is distinct from (old.latitude, old.longitude)
    and new.latitude is not null and new.longitude is not null;
  v_website text;
begin
  if new.venue_id is null or not public.merchant_outlet_is_verified(new.id) then
    return new;
  end if;

  select nullif(trim(link ->> 'url'), '')
  into v_website
  from jsonb_array_elements(
    case when jsonb_typeof(new.social_links) = 'array' then new.social_links else '[]'::jsonb end
  ) link
  where lower(link ->> 'platform') = 'website'
  limit 1;

  if v_website is not null and v_website !~* '^https://[^/@[:space:]]+\.[^/@[:space:]]+' then
    v_website := null;
  end if;

  update public.venues v
  set
    name = case
      when new.name is distinct from old.name and v_name is not null then v_name
      else v.name
    end,
    operating_hours = case
      when new.operating_hours is distinct from old.operating_hours
        then trim(coalesce(new.operating_hours, ''))
      else v.operating_hours
    end,
    opening_schedule = case
      when new.opening_schedule is distinct from old.opening_schedule then new.opening_schedule
      else v.opening_schedule
    end,
    unit_number = case
      when v_home_based then ''
      when new.unit_number is distinct from old.unit_number
        then trim(coalesce(new.unit_number, ''))
      else v.unit_number
    end,
    floor = case
      when v_home_based then ''
      when new.floor is distinct from old.floor then trim(coalesce(new.floor, ''))
      else v.floor
    end,
    latitude = case
      when v_home_based then null
      when v_pin_changed then new.latitude
      else v.latitude
    end,
    longitude = case
      when v_home_based then null
      when v_pin_changed then new.longitude
      else v.longitude
    end,
    address = case
      when v_hidden then null
      when new.address is distinct from old.address and v_address is not null then v_address
      else v.address
    end,
    postal_code = case
      when v_hidden then null
      when new.postal_code is distinct from old.postal_code and v_postal is not null then v_postal
      else v.postal_code
    end,
    closure_notice = case
      when v_closure_changed then v_effective_closure
      else v.closure_notice
    end,
    is_open = case
      when v_closure_changed then v_effective_closure is null
      else v.is_open
    end,
    contact_phone = case
      when new.contact_phone is distinct from old.contact_phone
        then nullif(trim(coalesce(new.contact_phone, '')), '')
      else v.contact_phone
    end,
    website_url = case
      when new.social_links is distinct from old.social_links then v_website
      else v.website_url
    end,
    cuisine_tags = case
      when new.cuisine_categories is distinct from old.cuisine_categories
        then coalesce(new.cuisine_categories, '{}')
      else v.cuisine_tags
    end,
    logo_url = case
      when new.profile_photo_url is distinct from old.profile_photo_url
        then nullif(trim(coalesce(new.profile_photo_url, '')), '')
      else v.logo_url
    end
  where v.id = new.venue_id;

  return new;
end;
$$;

revoke all on function app_private.sync_merchant_outlet_to_venue() from public, anon, authenticated;

create or replace function app_private.sync_merchant_outlet_to_venue_full(p_outlet_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  o public.merchant_outlets;
  v_closure text;
  v_name text;
  v_hours text;
  v_unit text;
  v_floor text;
  v_address text;
  v_postal text;
  v_phone text;
  v_logo text;
  v_home_based boolean;
  v_hidden boolean;
  v_has_pin boolean;
  v_website text;
begin
  select * into o from public.merchant_outlets mo where mo.id = p_outlet_id;

  if o.id is null or o.venue_id is null or not public.merchant_outlet_is_verified(o.id) then
    return null;
  end if;

  v_closure := coalesce(
    case
      when o.closed_until is not null and o.closed_until > now() then
        case
          when o.closed_until <=
            ((date_trunc('day', now() at time zone 'Asia/Singapore') + interval '1 day') at time zone 'Asia/Singapore')
            then 'Closed today'
          else 'Reopens ' || to_char(o.closed_until at time zone 'Asia/Singapore', 'FMDD Mon')
        end
    end,
    nullif(trim(coalesce(o.temporary_closure, '')), '')
  );
  v_name := nullif(trim(coalesce(o.name, '')), '');
  v_hours := nullif(trim(coalesce(o.operating_hours, '')), '');
  v_unit := nullif(trim(coalesce(o.unit_number, '')), '');
  v_floor := nullif(trim(coalesce(o.floor, '')), '');
  v_address := nullif(trim(coalesce(o.address, '')), '');
  v_postal := nullif(trim(coalesce(o.postal_code, '')), '');
  v_phone := nullif(trim(coalesce(o.contact_phone, '')), '');
  v_logo := nullif(trim(coalesce(o.profile_photo_url, '')), '');
  v_home_based := o.business_type = 'home_based';
  v_hidden := o.business_type = 'home_based' and o.location_privacy = 'hidden';
  v_has_pin := o.latitude is not null and o.longitude is not null;

  select nullif(trim(link ->> 'url'), '')
  into v_website
  from jsonb_array_elements(
    case when jsonb_typeof(o.social_links) = 'array' then o.social_links else '[]'::jsonb end
  ) link
  where lower(link ->> 'platform') = 'website'
  limit 1;

  if v_website is not null and v_website !~* '^https://[^/@[:space:]]+\.[^/@[:space:]]+' then
    v_website := null;
  end if;

  update public.venues v
  set
    name = coalesce(v_name, v.name),
    operating_hours = coalesce(v_hours, v.operating_hours),
    opening_schedule = coalesce(o.opening_schedule, v.opening_schedule),
    unit_number = case when v_home_based then '' else coalesce(v_unit, v.unit_number) end,
    floor = case when v_home_based then '' else coalesce(v_floor, v.floor) end,
    latitude = case
      when v_home_based then null
      when v_has_pin then o.latitude
      else v.latitude
    end,
    longitude = case
      when v_home_based then null
      when v_has_pin then o.longitude
      else v.longitude
    end,
    address = case when v_hidden then null else coalesce(v_address, v.address) end,
    postal_code = case when v_hidden then null else coalesce(v_postal, v.postal_code) end,
    closure_notice = v_closure,
    is_open = (v_closure is null),
    contact_phone = coalesce(v_phone, v.contact_phone),
    website_url = coalesce(v_website, v.website_url),
    cuisine_tags = coalesce(o.cuisine_categories, '{}'),
    logo_url = v_logo
  where v.id = o.venue_id;

  return o.venue_id;
end;
$$;

revoke all on function app_private.sync_merchant_outlet_to_venue_full(uuid) from public, anon, authenticated;

-- 10. Include mascot tables & taste_eval_sessions in PDPA export_my_data.
create or replace function app_private.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_data jsonb;
begin
  if v_user is null then
    raise exception 'export_my_data requires a signed-in user' using errcode = '42501';
  end if;

  v_data := jsonb_build_object(
    'profile',
      (select to_jsonb(t) from public.user_profiles t where t.id = v_user),
    'privacySettings',
      (select to_jsonb(t) from public.privacy_settings t where t.user_id = v_user),
    'appSettings',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_settings t where t.user_id = v_user), '[]'::jsonb),
    'notificationPreferences',
      (select to_jsonb(t) from public.notification_preferences t where t.user_id = v_user),
    'tasteVector',
      (select to_jsonb(t) from public.user_taste_vectors t where t.user_id = v_user),
    'quizResponses',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.quiz_responses t where t.user_id = v_user), '[]'::jsonb),
    'tasteEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.taste_interaction_events t where t.user_id = v_user), '[]'::jsonb),
    'favouriteDishes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_favourite_dishes t where t.user_id = v_user), '[]'::jsonb),
    'foodHistory',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_dish_affinities t where t.user_id = v_user), '[]'::jsonb),
    'stallHistory',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_affinities t where t.user_id = v_user), '[]'::jsonb),
    'reviews',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.reviews t where t.user_id = v_user), '[]'::jsonb),
    'posts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.posts t where t.author_id = v_user), '[]'::jsonb),
    'postComments',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_comments t where t.user_id = v_user), '[]'::jsonb),
    'postLikes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_likes t where t.user_id = v_user), '[]'::jsonb),
    'savedPosts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_saves t where t.user_id = v_user), '[]'::jsonb),
    'postShares',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_shares t where t.user_id = v_user), '[]'::jsonb),
    'hiddenPosts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.hidden_posts t where t.viewer_id = v_user), '[]'::jsonb),
    'bites',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.bites t where t.author_id = v_user), '[]'::jsonb),
    'biteReactions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.bite_reactions t where t.user_id = v_user), '[]'::jsonb),
    'follows',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.follows t where t.follower_id = v_user or t.followee_id = v_user), '[]'::jsonb),
    'followedStalls',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.stall_follows t where t.user_id = v_user), '[]'::jsonb),
    'activityDays',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_activity_days t where t.user_id = v_user), '[]'::jsonb),
    'blocks',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_blocks t where t.blocker_id = v_user), '[]'::jsonb),
    'contentReports',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.content_reports t where t.reporter_id = v_user), '[]'::jsonb),
    'postReports',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_reports t where t.reporter_id = v_user), '[]'::jsonb),
    'checklists',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.checklists t where t.user_id = v_user), '[]'::jsonb),
    'checklistItems',
      coalesce((
        select jsonb_agg(to_jsonb(i))
        from public.checklist_items i
        join public.checklists c on c.id = i.checklist_id
        where c.user_id = v_user
      ), '[]'::jsonb),
    'portfolios',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolios t where t.owner_id = v_user), '[]'::jsonb),
    'passportStamps',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.passport_stamps t where t.user_id = v_user), '[]'::jsonb),
    'foodCred',
      (select to_jsonb(t) from public.user_food_cred t where t.user_id = v_user),
    'foodCredEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.food_cred_events t where t.user_id = v_user), '[]'::jsonb),
    'stallSubmissions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_submissions t where t.user_id = v_user), '[]'::jsonb),
    'menuPhotoSubmissions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.menu_photo_submissions t where t.submitted_by = v_user), '[]'::jsonb),
    'activity',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.activity_events t where t.recipient_id = v_user), '[]'::jsonb),
    'merchantAccounts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_accounts t where t.user_id = v_user), '[]'::jsonb),
    'accountDeletionRequests',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.account_deletion_requests t where t.user_id = v_user), '[]'::jsonb),
    'reviewHelpfulVotes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.review_helpful_votes t where t.user_id = v_user), '[]'::jsonb),
    'portfolioItems',
      coalesce((
        select jsonb_agg(to_jsonb(i))
        from public.portfolio_items i
        join public.portfolios p on p.id = i.portfolio_id
        where p.owner_id = v_user
      ), '[]'::jsonb),
    'portfolioCollaborations',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolio_collaborators t where t.user_id = v_user), '[]'::jsonb),
    'portfolioFollows',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolio_follows t where t.user_id = v_user), '[]'::jsonb),
    'recommendationImpressions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.recommendation_impressions t where t.user_id = v_user), '[]'::jsonb),
    'passportProgressEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.passport_progress_events t where t.user_id = v_user), '[]'::jsonb),
    'stallInteractions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_interactions t where t.user_id = v_user), '[]'::jsonb),
    'missionProgress',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_mission_progress t where t.user_id = v_user), '[]'::jsonb),
    'moodSearchQueries',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.mood_search_queries t where t.user_id = v_user), '[]'::jsonb),
    'merchantMemberships',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_members t where t.user_id = v_user), '[]'::jsonb),
    'merchantClaimInterests',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_claim_interests t where t.claimed_by = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'profileFavouriteDishes',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.position) from public.profile_favourite_dishes t where t.user_id = v_user), '[]'::jsonb),
    'tasteRatings',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.dish_taste_ratings t where t.user_id = v_user), '[]'::jsonb),
    'catalogCorrections',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.catalog_corrections t where t.reporter_id = v_user), '[]'::jsonb),
    'notificationJobs',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.notification_jobs t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'portfolioPoints',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at) from public.leaderboard_events t where t.user_id = v_user), '[]'::jsonb),
    'achievementUnlocks',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.unlocked_at) from public.achievement_unlocks t where t.user_id = v_user), '[]'::jsonb),
    'leaderboardWeekResults',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.leaderboard_week_results t where t.user_id = v_user), '[]'::jsonb),
    'portfolioPicks',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.kind, t.slot) from public.portfolio_picks t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'leagueMemberships',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.league_memberships t where t.user_id = v_user), '[]'::jsonb),
    'leagueTier',
      (select to_jsonb(t) from public.league_user_tiers t where t.user_id = v_user),
    'leagueWeekResults',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.league_week_results t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'notificationReceipts',
      coalesce((select jsonb_agg(to_jsonb(t) - array['token', 'ticket_id', 'token_updated_at'])
        from public.notification_receipts t where t.user_id = v_user), '[]'::jsonb),
    'feedback',
      coalesce((select jsonb_agg(jsonb_build_object('category', t.category, 'message', t.message,
        'created_at', t.created_at, 'delivered_at', t.delivered_at))
        from public.user_feedback t where t.user_id = v_user), '[]'::jsonb),
    'inviteCredits',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.invite_credits t
        where t.inviter_id = v_user or t.invitee_id = v_user), '[]'::jsonb),
    'verifiedVisits',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.verified_passport_visits t where t.user_id = v_user), '[]'::jsonb),
    'passportMoments',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.passport_moments t where t.user_id = v_user), '[]'::jsonb),
    'leaderboardOptedOut',
      exists (select 1 from app_private.leaderboard_opt_outs t where t.user_id = v_user),
    'dishIntentVersions',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.dish_intent_versions t where t.user_id = v_user), '[]'::jsonb),
    'mascotDishTries',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.user_mascot_dish_tries t where t.user_id = v_user), '[]'::jsonb),
    'mascotCostumes',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.user_mascot_costumes t where t.user_id = v_user), '[]'::jsonb),
    'tasteEvalSessions',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.taste_eval_sessions t where t.user_id = v_user), '[]'::jsonb)
  );

  return jsonb_build_object(
    'exportVersion', 2,
    'generatedAt', now(),
    'categories', (select jsonb_agg(k order by k) from jsonb_object_keys(v_data) as k),
    'notIncluded', jsonb_build_array(
      'Push notification tokens (device identifiers that are only used to deliver alerts).',
      'Security, moderation and legal records. Email support to request these.',
      'Rate-limit counters and abuse-protection logs (security records, not personal content).',
      'Lists you reported (list reports are moderation records).'
    ),
    'data', v_data
  );
end;
$$;
