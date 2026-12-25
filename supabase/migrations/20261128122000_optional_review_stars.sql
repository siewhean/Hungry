-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/optional_review_stars.sql
-- Quick logs reuse submit_review and its stable review ID. Both existing numeric
-- constraints continue to reject stars outside the valid range.
alter table public.reviews alter column rating drop not null;

create function public.get_profile_entry_summary(p_user_id uuid)
returns table (entry_count bigint, has_public boolean)
language sql
volatile
security invoker
set search_path = ''
as $$
  with entries as (
    select r.id as entry_id,
      not app_private.review_is_moderation_hidden(r.id)
        and (r.rating is not null or length(btrim(r.text)) > 0 or exists (
          select 1 from public.review_photos rp where rp.review_id = r.id
        )) as public_entry
    from public.reviews r
    where r.user_id = p_user_id

    union all

    select coalesce(p.review_id, p.id), p.visibility = 'public'
    from public.posts p
    where p.author_id = p_user_id and p.deleted_at is null and p.status = 'published'
  )
  select count(distinct entry_id), coalesce(bool_or(public_entry), false)
  from entries;
$$;

revoke all on function public.get_profile_entry_summary(uuid) from public, anon;
grant execute on function public.get_profile_entry_summary(uuid) to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_profile_entry_summary', 1, 45, 'profile entry count and share eligibility');

create function app_private.delete_linked_post_for_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.posts
    set deleted_at = now()
  where review_id = old.id and author_id = old.user_id and deleted_at is null;
  return old;
end;
$$;

revoke all on function app_private.delete_linked_post_for_review() from public, anon, authenticated;

create trigger delete_linked_post_for_review
before delete on public.reviews
for each row execute function app_private.delete_linked_post_for_review();
