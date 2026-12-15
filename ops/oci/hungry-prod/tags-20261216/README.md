# Tag check, Dec 16, 2026

Checks halal against the MUIS list of certified eating places (Nov 19, 2026), and pork, beef,
shellfish, fish and vegetarian against each dish's name and description.

- tags_trial.sql: does everything, prints counts and samples, then undoes it all.
- tags_apply.sql: the same, kept, after backups to app_private.*_backup_20261216.
- tags_rollback.sql: restores the tags from those backups.

Halal is added for MUIS certified stalls and all their dishes. Halal stalls that are not on the MUIS
list are only counted, not changed. Run from this folder:
`psql -U postgres -f tags_trial.sql`
