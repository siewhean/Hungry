# Hungry prod on Oracle Cloud (self-hosted Supabase)

Stage 1 of the move off hosted Supabase. **Nothing here is applied by CI or by merging this PR.**
Everything runs by hand on the OCI VM, under `/opt/hungry-prod`, next to (never inside)
`/opt/hungry-staging` and the `matchday-*` containers. Ports 80 and 443 belong to matchday.

Why self-hosted Supabase and not Oracle Database: the app depends on Supabase auth, RLS, RPCs and
Edge Functions. Hosted prod runs PostgreSQL 17.11, PostGIS 3.3.7, pg_cron, pg_net, pgcrypto,
vector, pg_trgm, supabase_vault. The `supabase/postgres:17` image has them.

## Before you start (VM)

1. **Resize the VM first if you can.** Today it is 2 OCPU and 10 GB, with about 4.3 GB free. The default
   limits below add up to about 4.2 GB, so the staging stack must be stopped while prod runs. Always Free
   Ampere allows up to 4 OCPU and 24 GB in total (check the OCI console); resizing reboots the VM,
   including matchday, for a minute or two. After a resize, raise the `DB_*` values in `.env`.
2. Disk: 34 GB free of 83 GB. Prod is 1.5 GB of database, 57 MB of storage. Plan 20 GB for the
   database, WAL and one dump.
3. Cloudflare: `usehungry.com` (or `api.usehungry.com`) must be on Cloudflare DNS to use a named
   tunnel. Create tunnel `hungry-prod`, public hostname `api.usehungry.com` to `http://kong:8000`,
   and copy the tunnel token.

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

4. Edge Functions: copy the 11 folders from `supabase/functions` (plus `_shared`) into
   `volumes/functions/`, and copy Supabase's router from
   `docker/volumes/functions/main` of the supabase/supabase repo into `volumes/functions/main`
   (same tag as the `edge-runtime` image). Then `docker compose up -d`.
5. Reach the database from your Mac without opening a port:
   `ssh -L 54323:127.0.0.1:54323 <vm>` then `psql "postgresql://postgres@127.0.0.1:54323/postgres"`.

## Known gaps (fixed in Stage 2, the restore rehearsal)

- **Per-function JWT checks.** The router has one `VERIFY_JWT` switch. Seven functions are
  `verify_jwt = false` in `supabase/config.toml`; `check-photo-safety`, `ingest-menu-photo`,
  `mood-search` and `ops-dishes-draft` need a user token. Until the router gets a list, the stack
  runs with the switch off, so those four must check the user themselves. Confirm before cutover.
- **Rate-limit client IP.** Requests arrive through Cloudflare and Kong; check that GoTrue sees the
  caller's IP (otherwise all users share one limit).
- **Cron and Vault.** Vault URLs for the 13 cron jobs must point at the new functions
  (`http://functions:9000/<name>` from inside Docker) and the worker tokens must be re-created.
- **Stored URLs.** `venues.logo_url` and any other column holding `https://<ref>.supabase.co/...`
  must be rewritten to `https://api.usehungry.com/...` (scripts/db/move-project.sh did this once).
- **Image transforms** are off (no imgproxy). Check the app does not call `/render/image`.
- **Tooling.** `scripts/db/common.sh` (PROD_REF, pooler URL parsing), ship.sh, rehearse.sh and the
  nightly-backup workflow still target hosted Supabase. Stage 2 changes them.

## Backups

Not set up by this PR. Stage 2 adds a nightly encrypted `pg_dump` copied off the VM (OCI Object
Storage and a second copy), and a monthly restore drill with `scripts/db/restore-drill.sh`.
