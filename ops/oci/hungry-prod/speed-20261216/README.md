# Speed round 2 (Dec 16)

From the speed audit (ops/oci/hungry-prod/perf/app-audit.sh, first run 2026-12-16 19:37 SGT):
"Nearest" dish lists took 26 s, stall search for "chicken rice" 34 s (it failed for every user:
anon times out at 3 s, signed in at 8 s), and the database held 5 full catalog copies (1.5 million
dish cards, 4.2 GB) in a 2 GB container, so most first calls read from disk.

What round2.sh does on the live database:
1. 20261216231000_catalog_release_retention: app_private.catalog_prune_old_releases() and an hourly
   pg_cron job that keeps the active release and the newest retired one.
2. Removes the old releases now (one per statement), then vacuums the card tables.
3. 20261216232000_speed_round2_catalog: release-scoped location indexes on dish and stall cards,
   drops two never-used indexes (525 MB), and bounds "Nearest" dish lists to the nearest 1,500 cards
   (widening when that holds fewer than 100 matches, so results and counts are unchanged).

Tested on a local copy (616,000 synthetic cards, same function body rebuilt from the migrations):
Nearest 1.4 to 1.7 s became 20 to 40 ms, with identical items, cursors and counts on pages 1 and 2
for 9 filter combinations. The rollback restores the function byte for byte.

Run on the Mac: `STEP=trial bash round2.sh` (dry run, undone), then `STEP=apply bash round2.sh`.
Undo: supabase/rollbacks/20261216232000_speed_round2_catalog.down.sql and
20261216231000_catalog_release_retention.down.sql. Removed releases cannot come back; a publish
rebuilds the current catalog.
