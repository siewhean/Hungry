# Hungry prod on Oracle Cloud (self-hosted Supabase)

Stage 1 of the move off hosted Supabase. **Nothing here is applied by CI or by merging this PR.**
Everything runs by hand on the OCI VM, under `/opt/hungry-prod`, next to (never inside)
`/opt/hungry-staging` and the `matchday-*` containers. Ports 80 and 443 belong to matchday.

Why self-hosted Supabase and not Oracle Database: the app depends on Supabase auth, RLS, RPCs and
Edge Functions. Hosted prod runs PostgreSQL 17.11, PostGIS 3.3.7, pg_cron, pg_net, pgcrypto,
vector, pg_trgm, supabase_vault. The `supabase/postgres:17` image has them.

## Before you start (VM)

1. **Memory is the limit.** Always Free Ampere is 2 OCPU and 12 GB in total per tenancy (Oracle's
   Always Free page, checked 2026-12-06), and this VM is already 2 OCPU / 10 GB, so there is no free
   upgrade beyond 12 GB. About 4.3 GB is free today. The default limits below add up to about 4.2 GB, so
   stop the staging stack while prod runs, and find what else uses memory on the VM
   (`ps aux --sort=-%mem | head`). A bigger shape is a paid change; decide that after the Stage 2
   rehearsal shows how much the database really needs. Always Free instances can also be reclaimed when
   idle (CPU, network and memory all under 20% for 7 days); a busy prod stack avoids that.
2. Disk: 34 GB free of 83 GB. Prod is 1.5 GB of database, 57 MB of storage. Plan 20 GB for the
   database, WAL and one dump.
3. Cloudflare: a named tunnel needs the hostname's domain on Cloudflare DNS. `usehungry.com` is on
   Namecheap's DNS today (nameservers dns1/dns2.registrar-servers.com), so either move its DNS to
   Cloudflare (import and compare every record first: the website on Vercel and the `mail.` Resend
   records) or use a separate domain for the API. Create tunnel `hungry-prod`, public hostname to
   `http://kong:8000`, and copy the tunnel token.

## Google sign-in (from the Mac)

GoTrue on the VM starts with Google off. To turn it on: in Google Cloud Console, open the Web application OAuth
client the app uses and add `https://api.usehungry.com/auth/v1/callback` to its Authorised redirect URIs, then run
`VM=opc@129.146.6.204 VM_KEY="$HOME/.ssh/<key>" ops/oci/hungry-prod/google-signin.sh`. It asks for the client ID and
secret (secret hidden), sets `AUTH_GOOGLE_ENABLED`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` in `.env`, recreates
only the auth container and checks GoTrue reports Google as on. The iPhone app needs no new build for this.

## Steps (sh, on the VM)

```bash
sudo mkdir -p /opt/hungry-prod && sudo chown "$USER" /opt/hungry-prod
# from your Mac, in the Hungry checkout (after this PR is merged):
scp -r ops/oci/hungry-prod/. <vm>:/opt/hungry-prod/
cd /opt/hungry-prod
./setup.sh                      # makes .env with new secrets, kong.yml, volume folders
nano .env                       # add CLOUDFLARE_TUNNEL_TOKEN (and Google values later)
nano .env.functions             # add function secrets (never paste them in chat)
./setup.sh --check              # file modes and memory budget
docker compose -f /opt/hungry-staging/docker-compose.yml stop   # only if memory is short
docker compose config -q && docker compose up -d db
docker compose ps               # wait for db "healthy"
```

4. Edge Functions (use `functions-sync.sh`; pause the 13 cron jobs on the VM first with
   `select cron.alter_job(jobid, active := false) from cron.job`, so the VM does not act on copied data before cutover): copy the 11 folders from `supabase/functions` (plus `_shared`) into
   `volumes/functions/`, and copy Supabase's router from
   `docker/volumes/functions/main` of the supabase/supabase repo into `volumes/functions/main`
   (same tag as the `edge-runtime` image). Then `docker compose up -d`.
5. Reach the database from your Mac without opening a port:
   `ssh -L 54323:127.0.0.1:54323 <vm>` then `psql "postgresql://postgres@127.0.0.1:54323/postgres"`.

## Rebuilding an empty database (rehearsal only)

Start `db`, wait for healthy, then start `auth` **before** `storage`, `rest` and Kong, and
check `select to_regprocedure('auth.jwt()')` is not null before running any bootstrap. The image's
init SQL needs `db/webhooks.sql` (98) ahead of `db/roles.sql` (99); without it the init stops
part-way, passwords are not set and auth cannot finish its migrations.

## Known gaps (fixed in Stage 2, the restore rehearsal)

- **Per-function JWT checks.** Done: `functions-sync.sh` builds Supabase's router with the seven
  `verify_jwt = false` functions (from `supabase/config.toml`) exempt, and compose sets `VERIFY_JWT: "true"`.
  Check one function that needs a user token (it must answer 401 without one) before cutover.
- **Rate-limit client IP.** Requests arrive through Cloudflare and Kong; check that GoTrue sees the
  caller's IP (otherwise all users share one limit).
- **Cron and Vault.** Vault URLs for the 13 cron jobs must point at the new functions
  (`http://functions:9000/<name>` from inside Docker) and the worker tokens must be re-created.
- **Stored URLs.** `venues.logo_url` and any other column holding `https://<ref>.supabase.co/...`
  must be rewritten to `https://api.usehungry.com/...` (scripts/db/move-project.sh did this once).
- **Image transforms** are off (no imgproxy). Check the app does not call `/render/image`.
- **Tooling.** `scripts/db/common.sh` (PROD_REF, pooler URL parsing), ship.sh and rehearse.sh still
  target hosted Supabase. The nightly-backup workflow is now on demand only; the VM backs up nightly.

## Stage 2: backups and the restore rehearsal

Nothing below touches hosted prod except reads, and nothing is cut over.

**Nightly backup (on the VM).** Needs `age` and, optionally, `rclone` on the VM.
```bash
sudo dnf install -y age            # or download the age release for arm64
mkdir -p /opt/hungry-prod/backup && cp backup/nightly.sh backup/run-nightly.sh /opt/hungry-prod/backup/
# crontab -e   (02:40 Singapore = 18:40 UTC). Replace any older line that calls nightly.sh directly.
40 18 * * * BACKUP_AGE_PUBLIC_KEY=age1... BACKUP_RCLONE_REMOTE=oci:hungry-backups /opt/hungry-prod/backup/run-nightly.sh >>/var/log/hungry-backup.log 2>&1
```
`run-nightly.sh` runs `nightly.sh` and emails the owner through Resend (the `RESEND_API_KEY` and
`RESEND_FROM` already in `.env.functions`, sent to `REPORT_DIGEST_TO` or `BACKUP_ALERT_TO`) when the
backup fails, when there is no off-VM copy, or when the disk is over 80% full. A clean night sends
nothing and logs `backup-check ok`. This replaces the GitHub nightly-backup schedule, which pointed
at the frozen hosted project. Check it once: `tail -3 /var/log/hungry-backup.log` the next morning,
and `rclone ls oci:hungry-backups | tail -3` to see the off-VM copy.
Use the same age public key as the GitHub nightly backup. The private key never goes on the VM.
`BACKUP_RCLONE_REMOTE` is an off-VM copy (OCI Object Storage Always Free); without it the script warns.

**Restore rehearsal (from sh's Mac).** The SSH tunnel keeps Postgres closed to the internet.
```bash
ssh -N -L 54323:127.0.0.1:54323 <vm> &
export SRC_DB_URL=postgresql://postgres.frluxwpqqyomiqmjzavd@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
read -rs "SRC_PGPASSWORD?Hosted prod password: "; export SRC_PGPASSWORD
export DST_DB_URL=postgresql://postgres@127.0.0.1:54323/postgres
read -rs "DST_PGPASSWORD?VM database password: "; export DST_PGPASSWORD   # POSTGRES_PASSWORD in the VM's .env
export SRC_API_URL=https://frluxwpqqyomiqmjzavd.supabase.co DST_API_URL=https://api.usehungry.com
scripts/db/move-project.sh bootstrap       # all migrations into the empty VM database
scripts/db/move-project.sh data            # rows: public, app_private, auth.users, auth.identities
scripts/db/move-project.sh rewrite-urls    # old project URL -> api.usehungry.com in every text/json column
scripts/db/move-project.sh verify          # row counts and hashes match hosted prod
scripts/db/move-project.sh secrets         # Vault secrets; prints ACCOUNT_DELETION_WORKER_TOKEN and REPORT_DIGEST_TOKEN
```
Put the two printed tokens into `.env.functions` on the VM. Then `storage` (needs both service_role keys),
the functions folders, and the smoke SQL. Stop `hungry-staging` first so the VM has memory to spare.
Auth sessions are not copied: everyone signs in again at cutover.

## Keep search data warm

`perf/warm-catalog.sh` runs a small set of the reads Search makes (24: suggestions, dish, stall and
first-letter results for six common foods), so their pages stay in the database's memory. Cron runs
it every minute; it warms every 10 minutes (`WARM_EVERY`) and within a minute of a publish, and
otherwise does nothing. It skips while another warm-up, a publish or a clean-up is running, and stops
if one starts. It is read-only (the SQL rolls back) and runs straight in the database, so it never
counts against a diner's request caps. Measured 2026-12-22: about 3.3 s a run (the earlier 123-read
version took about 25 s every 5 minutes). Without it, the first stall search after hours of quiet
passed a guest's 3 s limit (HTTP 500).
```bash
mkdir -p /opt/hungry-prod/perf /opt/hungry-prod/logs
cp perf/warm-catalog.sh perf/warm-catalog.sql /opt/hungry-prod/perf/
/opt/hungry-prod/perf/warm-catalog.sh && tail -1 /opt/hungry-prod/logs/warm-catalog.log
# crontab -e   (add this line)
* * * * * /opt/hungry-prod/perf/warm-catalog.sh >/dev/null 2>&1
```
Each run adds one line to `/opt/hungry-prod/logs/warm-catalog.log` (`ok ... reads in N ms`,
`skip ...` or `FAILED ...`). To stop it, remove the crontab line.

Search answers are also cached for 60 s in Cloudflare's Singapore edge by the Worker in
`ops/cloudflare/catalog-edge-cache` (see its README).
