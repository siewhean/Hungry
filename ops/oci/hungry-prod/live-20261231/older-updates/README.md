# Older database updates that live never got (version 3, final)

Fitted on Dec 31, 2026 to the list the Mac made at 00:15 SGT (`live-vs-main-differences-20261231.txt`), plus the three changes of that night. Two parts, in this order.
All SQL goes through the same psql command as the ranking change (`-X -v ON_ERROR_STOP=1`, user postgres).

## Before anything
- One job at a time. No publish, import or backup running. Not between 02:35 and 03:30 SGT.
- Check `SHA256SUMS`.

## Part 1, fixes (seconds)
1. `1-check.sql` with `-At > check.out`: every line ok. It prints one count, no names. If "functions to replace are the expected ones" says STOP, stop and send check.out: it then also holds those functions' text (code, not data), so the set can be fitted. Nothing has changed at that point.
2. `2-save-old.sql` with `-qAt > old-defs.sql`: last line must be `-- end`.
3. `bash run.sh trial | psql`: verify lines ok, last line ROLLBACK.
4. Normal database backup, as before the ranking change.
5. `bash run.sh apply | psql`: last line COMMIT.
6. `4-verify.sql` with `-At`: every line ok.
Undo: `bash run.sh undo | psql`. It deletes nobody's data.

## Part 2, meals (about a minute)
A label for each dish, used by the meal picks on Home. Dish writes wait while it runs, reading does not.
1. `1-check.sql`, 2. `bash run.sh trial | psql` (send the times and the label count), 3. `bash run.sh apply | psql`, 4. `4-verify.sql`.
Undo: `bash run.sh undo | psql`.
Run it after the meal, food group and halal label changes, because each of those rewrites labels for the dishes it touches.

## What part 1 covers
20261216180000, and the second files numbered 20261218090000 and 20261218140000. Live's ledger lists 20261216180000 as run, but none of its changes are there. 25 functions change and 4 are new.
After it, visitors who aren't signed in can read public food portfolios, rankings and reviews with their dishes.

## Left out on purpose
- The step that makes every private account public, and the three functions that would ignore the setting (`can_read_author_content`, `get_profile_card`, `find_public_profile_by_handle`). Tested: a private account's posts, picks, lists and counts stay hidden from visitors and from people who don't follow them.
- The Home feed. Live already runs a newer and faster one than main, from the Top 3 updates.
- The 22 Top 3 database updates (20261224120000 to 20261227040000). Live already has all of them.
- Functions live has in a newer form: request counter, dish search, meal reminders. Data export is patched, not replaced.
- 6 search functions, 15 indexes, 2 photo rules, 1 trigger and 2 access rules that differ for reasons nobody wrote down, probably work done by hand on live or the Dec 29 storage cleanup. Not touched, and worth a separate look.
- The migration ledger. Two numbers were used twice, so the repository gets fixed first.

## Tested on a copy, Dec 31
The copy has what live's list shows, plus the three changes of Dec 31. Trial left no trace, apply and verify ok, undo put everything back. The app's own checks pass, except one old line in the portfolio picks check that a later update in main replaced. Part 2 was timed with 300,000 made up dishes.
