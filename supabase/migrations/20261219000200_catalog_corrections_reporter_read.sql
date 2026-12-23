-- Allow reporters to read their own submitted catalog corrections so Activity Inbox
-- notifications can display what was reported and what changed when resolved.

drop policy if exists catalog_corrections_reporter_read on public.catalog_corrections;
create policy catalog_corrections_reporter_read
  on public.catalog_corrections
  for select
  to authenticated
  using (reporter_id = auth.uid());
