-- down-loses-data: removes newly added rate-limit rules and helper RPCs from this migration
-- Rollback for 20261214090000_audit_p0_integrity_fixes.sql

drop function if exists public.enqueue_post_report_digest(uuid, text);
drop function if exists public.delete_review(uuid, boolean);

delete from app_private.request_rate_rules
where route in (
  'rpc/get_catalog_publication_version',
  'rpc/get_public_dish_venue_labels',
  'rpc/get_saved_dish_cards',
  'rpc/get_stall_stamp_facts',
  'rpc/delete_review',
  'rpc/enqueue_post_report_digest'
);

create trigger delete_linked_post_for_review
before delete on public.reviews
for each row execute function app_private.delete_linked_post_for_review();
