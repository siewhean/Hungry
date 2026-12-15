# Live database catch-up, 16 Dec 2026

The live Oracle database was missing 32 migrations that the app on `codex/unified-staging`
relies on (20261117200000 to 20261214093000; some were added later with older dates). `catchup_body.sql` runs them in version order,
drops the `begin;`/`commit;` lines inside 20261124002000 so it runs in the one
transaction, records each in `supabase_migrations.schema_migrations`, then keeps
`get_discovery_feed_by_location` as `security definer` (the Home feed speed fix from 15 Dec).

- `catchup_trial.sql`: runs everything in one transaction, then rolls back. Changes nothing.
- `catchup_apply.sql`: the same, but commits.

Take a `pg_dump` backup before `catchup_apply.sql`.

In 20261118080000 the two `search_dishes` anchor patches are left out: live already has
20261127140000's version of `search_dishes`, so those anchors no longer match (7 found, 4 expected).
Live search keeps working as it does today; the multi-flag dietary fix from that patch is a follow-up.

Other live differences handled in `catchup_body.sql`:
- PostGIS is in `public` on live (not `extensions`), so `extensions.geography` and `extensions.st_*`
  become `public.*` in 20261128125100, 20261214090000, 20261214091000 and 20261214093000.
- 20261118080000: the 15-argument `submit_user_stall_submission` is already in `app_private` on live,
  so that one `set schema` is skipped.
- 20261124002000: gallery rows are only added for dishes that exist on live.
