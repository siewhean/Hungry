lock table public.user_profiles, public.invite_credits in share row exclusive mode;

create schema if not exists rollback_archive;
revoke all on schema rollback_archive from public, anon, authenticated;
create table if not exists rollback_archive.invite_credits_20261128130000 as select * from public.invite_credits with no data;
revoke all on table rollback_archive.invite_credits_20261128130000 from public, anon, authenticated;
insert into rollback_archive.invite_credits_20261128130000 select * from public.invite_credits;
create table if not exists rollback_archive.profile_handles_20261128130000 as select id, handle, handle_changed_at, invited_by_user_id from public.user_profiles where handle is not null or invited_by_user_id is not null with no data;
revoke all on table rollback_archive.profile_handles_20261128130000 from public, anon, authenticated;
insert into rollback_archive.profile_handles_20261128130000 select id, handle, handle_changed_at, invited_by_user_id from public.user_profiles where handle is not null or invited_by_user_id is not null;

delete from app_private.request_rate_rules where route = 'rpc/claim_profile_handle';
delete from app_private.request_rate_rules where route = 'rpc/find_public_profile_by_handle';
delete from app_private.request_rate_rules where route = 'rpc/redeem_profile_invite';
drop function public.redeem_profile_invite(uuid);
drop function public.find_public_profile_by_handle(text);
drop function public.claim_profile_handle(text, boolean);
drop function app_private.redeem_profile_invite(uuid);
drop function app_private.find_public_profile_by_handle(text);
drop function app_private.claim_profile_handle(text, boolean);
drop table public.invite_credits;
alter table public.user_profiles
  drop column invited_by_user_id,
  drop column handle_changed_at,
  drop column handle;
