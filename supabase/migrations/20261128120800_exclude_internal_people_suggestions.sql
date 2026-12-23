-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/exclude_internal_people_suggestions.sql
-- Internal staff and seeded diners never count as taste suggestions.

create or replace function app_private.get_people_suggestions(p_limit integer default 20)
returns table (
  user_id uuid,
  display_name text,
  avatar_url text,
  taste_match integer,
  mutual_count integer,
  recent_activity integer,
  reason text
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with viewer as (
    select auth.uid() as id
  ),
  my_follows as (
    select f.followee_id as id
    from public.follows f, viewer v
    where f.follower_id = v.id and f.status = 'approved'
  ),
  -- People the caller's follows follow ("friends of friends"), with how many of them.
  fof as (
    select f.followee_id as id, count(distinct f.follower_id)::integer as mutuals
    from public.follows f
    join my_follows mf on mf.id = f.follower_id
    where f.status = 'approved'
    group by f.followee_id
  ),
  -- Recently active diners: reviews or published posts in the last 60 days.
  active as (
    select x.user_id as id, count(*)::integer as actions
    from (
      select r.user_id from public.reviews r
      where r.created_at > now() - interval '60 days' and r.user_id is not null
      union all
      select p.author_id from public.posts p
      where p.status = 'published' and p.deleted_at is null
        and p.published_at > now() - interval '60 days'
    ) x
    group by x.user_id
  ),
  -- Diners with a palate, most recently updated first (bounded so the scan stays small).
  palates as (
    select t.user_id as id
    from public.user_taste_vectors t
    order by t.updated_at desc nulls last
    limit 1000
  ),
  pool as (
    select id from fof
    union
    select id from (select id from active order by actions desc limit 500) a
    union
    select id from palates
  ),
  scored as (
    select
      up.id,
      up.display_name,
      up.avatar_url,
      app_private.taste_match_score(
        me.sweet, me.spicy, me.sour, me.salty, me.rich, me.aromatic,
        t.sweet, t.spicy, t.sour, t.salty, t.rich, t.aromatic
      ) as match,
      coalesce(fof.mutuals, 0) as mutuals,
      coalesce(active.actions, 0) as actions
    from pool
    cross join viewer v
    join public.user_profiles up on up.id = pool.id
    join auth.users account on account.id = up.id
    left join public.privacy_settings ps on ps.user_id = up.id
    left join public.user_taste_vectors t on t.user_id = up.id
    left join public.user_taste_vectors me on me.user_id = v.id
    left join fof on fof.id = up.id
    left join active on active.id = up.id
    where v.id is not null
      and up.id <> v.id
      and coalesce(lower(account.email), '') not like '%@internal.hungry.test'
      and coalesce(account.raw_app_meta_data ->> 'is_internal', 'false') <> 'true'
      and coalesce(ps.account_visibility, 'public') = 'public'
      and not app_private.account_is_deactivated(up.id)
      and not app_private.app_user_block_exists(v.id, up.id)
      and not exists (
        select 1 from public.follows f
        where f.follower_id = v.id and f.followee_id = up.id
      )
  )
  select
    s.id,
    coalesce(nullif(btrim(s.display_name), ''), 'Hungry User'),
    s.avatar_url,
    s.match,
    s.mutuals,
    s.actions,
    case
      when s.mutuals > 0 then 'mutual'
      when coalesce(s.match, 0) >= 75 then 'taste'
      else 'active'
    end
  from scored s
  -- Someone with nothing in common and no recent activity is not a suggestion.
  where s.mutuals > 0 or coalesce(s.match, 0) >= 60 or s.actions > 0
  order by
    (0.6 * coalesce(s.match, 50) + 8 * least(s.mutuals, 5) + 4 * least(s.actions, 5)) desc,
    s.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;
