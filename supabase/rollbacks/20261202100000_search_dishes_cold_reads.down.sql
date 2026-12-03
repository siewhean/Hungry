-- down-loses-data: none; drops only the index and helper this migration created and restores the earlier helpers.
set local lock_timeout = '2s';

create function app_private.search_dish_tag_ids(q text)
returns setof text
language sql
stable
strict
rows 500
security invoker
set search_path = pg_catalog, public, extensions
as $$
  select d.id from public.dishes d
  where coalesce(d.food_type, '') ilike '%' || q || '%'
    or app_private.catalog_tag_text(d.taste_tags) ilike '%' || q || '%'
    or app_private.catalog_tag_text(d.cuisine_tags) ilike '%' || q || '%'
  union
  select d.id from public.venues v
  join public.dishes d on d.venue_id = v.id
  where app_private.catalog_tag_text(v.cuisine_tags) ilike '%' || q || '%'
$$;

revoke all on function app_private.search_dish_tag_ids(text) from public, anon, authenticated;
grant execute on function app_private.search_dish_tag_ids(text) to anon, authenticated, service_role;

create or replace function app_private.search_dish_name_fuzzy_rows(q text)
returns table (id text, rating_avg numeric, name_sim real, shown boolean, is_ilike boolean)
language sql
stable
strict
rows 500
security invoker
set search_path = pg_catalog, public, extensions
as $$
  select d.id, d.rating_avg, similarity(d.name, q),
    public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url),
    d.name ilike '%' || q || '%'
  from public.dishes d
  where d.name % q
$$;

create or replace function app_private.search_dish_name_close_rows(q text)
returns table (id text, rating_avg numeric, name_sim real, shown boolean, is_ilike boolean)
language sql
stable
strict
rows 500
security invoker
set search_path = pg_catalog, public, extensions
-- float4(0.65) as a double: the operator compares a real similarity with this threshold, and a
-- candidate scoring exactly the substring floor must stay eligible (it ties and the rating decides).
set pg_trgm.similarity_threshold = '0.6499999761581421'
as $$
  select d.id, d.rating_avg, similarity(d.name, q),
    public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url),
    d.name ilike '%' || q || '%'
  from public.dishes d
  where d.name % q
$$;

do $rollback$
declare
  v_sig constant regprocedure :=
    'public.search_dishes(text,double precision,double precision,integer,text[],integer,
      double precision,text,text,text,text[],numeric,boolean,text[],text[])'::regprocedure;
  v_new constant text := $new$      (
        with a_ok as materialized (
          select r.id, r.rating_avg, greatest(r.name_sim, 0.65::real) as score
          from params
          cross join lateral app_private.search_dish_name_ilike_rows(params.query) r
          where nullif(trim(coalesce(p_query, '')), '') is not null
            and params.query is not null
            and nullif(p_venue_id, '') is null
            and r.shown
        ),
        gate as materialized (
          select count(*) >= 250 as many from (select 1 from a_ok limit 250) g
        ),
        b_ok as (
          select r.id, r.rating_avg, r.name_sim as score
          from params
          cross join lateral app_private.search_dish_name_fuzzy_rows(params.query) r
          where nullif(trim(coalesce(p_query, '')), '') is not null
            and params.query is not null
            and nullif(p_venue_id, '') is null
            and r.shown and not r.is_ilike
            and not (select many from gate)
          union all
          select r.id, r.rating_avg, r.name_sim
          from params
          cross join lateral app_private.search_dish_name_close_rows(params.query) r
          where nullif(trim(coalesce(p_query, '')), '') is not null
            and params.query is not null
            and nullif(p_venue_id, '') is null
            and r.shown and not r.is_ilike
            and (select many from gate)
        )
        select u.id as dish_id
        from (select * from a_ok union all select * from b_ok) u
        order by u.score desc, u.rating_avg desc, u.id
        limit 250
      )

      union all

      (
        select d.id as dish_id
        from dishes d
        join venues v on v.id = d.venue_id
        cross join params
        where nullif(trim(coalesce(p_query, '')), '') is not null
          and params.query is not null
          and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
          and nullif(p_venue_id, '') is null
          and (
            v.name ilike '%' || params.query || '%'
            or v.name % params.query
          )
        order by greatest(
          similarity(v.name, params.query),
          case when v.name ilike '%' || params.query || '%' then 0.55 else 0 end
        ) desc, d.rating_avg desc, d.id
        limit 250
      )

      union all

      (
        select d.id as dish_id
        from params
        cross join lateral app_private.search_dish_tag_ids(params.query) as t(id)
        join dishes d on d.id = t.id
        where nullif(trim(coalesce(p_query, '')), '') is not null
            and params.query is not null
            and nullif(p_venue_id, '') is null
          and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
        order by d.rating_avg desc, d.id
        limit 250
      )$new$;
  v_open constant text := '    from (' || chr(10) || '      (' || chr(10);
  v_close constant text := 'limit 250' || chr(10) || '      )' || chr(10) || chr(10) ||
    '      union all' || chr(10) || chr(10) || '      (' || chr(10) ||
    '        select d.id as dish_id' || chr(10) || '        from dishes d' || chr(10) ||
    '        join venues v on v.id = d.venue_id' || chr(10) || '        join buildings b on b.id = d.building_id';
  v_def text := pg_get_functiondef(v_sig);
  v_at integer;
  v_to integer;
begin
  v_at := strpos(v_def, v_open) + length('    from (' || chr(10));
  v_to := strpos(v_def, v_close) + length('limit 250' || chr(10) || '      )');
  if v_at <= length('    from (' || chr(10)) or v_to <= v_at
    or md5(substr(v_def, v_at, v_to - v_at)) <> '333f43ca093afe78b8520f263a3af7f5'
  then
    raise exception 'search_dishes unscoped text arms differ from what this migration installed';
  end if;
  execute overlay(v_def placing v_new from v_at for v_to - v_at);
end;
$rollback$;

drop function app_private.search_dish_tag_rows(text);
drop index public.idx_dishes_name_gist_trgm;

notify pgrst, 'reload schema';
