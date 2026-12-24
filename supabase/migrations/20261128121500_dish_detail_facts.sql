-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/dish_detail_facts.sql
set local lock_timeout = '2s';

create index dish_detail_favourite_count_idx on public.user_favourite_dishes (dish_id);

create function public.get_dish_display_facts(p_dish_id text)
returns table (saved_count bigint, price_checked_at timestamptz, taste_verified boolean)
language sql
volatile
security definer
set search_path = pg_catalog, public
as $$
  select
    (select count(*) from public.user_favourite_dishes f where f.dish_id = d.id),
    d.price_checked_at,
    exists (
      select 1
      from public.dish_flavor_tags tag
      join public.dish_taste_vectors taste on taste.dish_id = tag.dish_id
      where tag.dish_id = d.id
        and tag.source = taste.source
        and tag.suggested_vector is not null
        and round((tag.suggested_vector::real[])[1]::numeric, 2) = taste.sweet
        and round((tag.suggested_vector::real[])[2]::numeric, 2) = taste.spicy
        and round((tag.suggested_vector::real[])[3]::numeric, 2) = taste.sour
        and round((tag.suggested_vector::real[])[4]::numeric, 2) = taste.salty
        and round((tag.suggested_vector::real[])[5]::numeric, 2) = taste.rich
        and round((tag.suggested_vector::real[])[6]::numeric, 2) = taste.aromatic
        and tag.status = 'applied'
        and tag.reviewed_by is not null
        and tag.reviewed_at is not null
    )
  from public.dishes d
  where d.id = p_dish_id
    and d.archived_at is null
    and not d.merchant_draft
    and not exists (
      select 1 from app_private.catalog_excluded_venues excluded where excluded.venue_id = d.venue_id
    )
    and public.catalog_menu_is_displayable(
      d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
    );
$$;

revoke all on function public.get_dish_display_facts(text) from public, anon, authenticated;
grant execute on function public.get_dish_display_facts(text) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_dish_display_facts', 90, 120, 'Dish save total and verified taste and price provenance');
