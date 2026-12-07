# Cutover: hosted Supabase prod to the self-hosted stack

Hosted prod is read-only and its API is blocked (HTTP 402, Free plan over 500 MB), so nobody can
write to it and the VM copy of 2026-12-06 is still current. Check that first (step 1).

1. **Confirm the copy is current.** On a Mac with the hosted pooler URL: `show default_transaction_read_only`
   is `on` (read-only), and `scripts/db/move-project.sh verify` still passes. If hosted prod ever takes
   writes again, re-run `data` + `verify` before going on.
2. **Backup.** `/opt/hungry-prod/backup/nightly.sh` has a recent copy (nightly at 18:40 UTC).
3. **Turn the 13 scheduled jobs back on** (VM, they were paused so test keys could not double-send):
   `docker exec hungry-prod-db psql -U postgres -c "select count(*) filter (where active) from cron.job"` (0),
   then `select cron.alter_job(jobid, active := true) from cron.job;`, then the count again (13).
4. **Point the app at the VM.** On a branch: `ANON_KEY=<VM anon key> ops/oci/hungry-prod/cutover/app-config.sh`,
   open a PR, merge. Then ship a build or an EAS Update of the `production` channel (the URL is baked in at
   bundle time, so the old app keeps calling hosted prod until it updates). Testers sign in again once.
5. **Smoke** on a phone: sign in with an email code, open Home and a stall, search a dish.
6. **Keep hosted prod** untouched as a read-only snapshot for 30 days, then delete.

Rollback: the old URL and key are in git history of `eas.json` / `.env.production`; revert the PR and
update again. Hosted prod stays blocked until its plan is upgraded, so a rollback only helps if that is done.

Known gaps at cutover: no photos or logos (buckets are empty, re-upload with `upload_brand_logos.py`),
`app_private.dish_search` is empty (unused until the search step), Anthropic / Google Vision / Gemini keys
are not set (AI features and photo checks fail until added to `/opt/hungry-prod/.env.functions` and the
functions restarted).
