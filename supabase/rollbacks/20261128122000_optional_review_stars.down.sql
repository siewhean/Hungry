-- down-loses-data: Removes only this RPC rate-rule row. The NOT NULL restoration refuses rollback if unrated logs exist.
-- A rollback after real quick logs exist requires an explicit retention decision.
-- SET NOT NULL fails atomically rather than changing their ratings or losing them.
alter table public.reviews alter column rating set not null;

drop trigger delete_linked_post_for_review on public.reviews;
drop function app_private.delete_linked_post_for_review();
delete from app_private.request_rate_rules where route = 'rpc/get_profile_entry_summary';
drop function public.get_profile_entry_summary(uuid);
