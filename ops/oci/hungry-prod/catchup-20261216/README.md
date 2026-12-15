# Live database catch-up, 16 Dec 2026

The live Oracle database was missing 22 migrations that the app on `codex/unified-staging`
relies on (20261126230000 to 20261214093000). `catchup_body.sql` runs them in version order,
records each in `supabase_migrations.schema_migrations`, then keeps
`get_discovery_feed_by_location` as `security definer` (the Home feed speed fix from 15 Dec).

- `catchup_trial.sql`: runs everything in one transaction, then rolls back. Changes nothing.
- `catchup_apply.sql`: the same, but commits.

Take a `pg_dump` backup before `catchup_apply.sql`.
