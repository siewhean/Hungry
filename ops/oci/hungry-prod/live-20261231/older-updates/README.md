# Older database updates that live never got

Prepared Dec 31, 2026. Two parts, run in this order, each with check, backup, trial, apply, verify and undo.
All SQL goes through the same psql command as the ranking change (`-X -v ON_ERROR_STOP=1`, user postgres).

## Before anything
- Compare list first: if `fixes/1-check.sql` prints STOP on "functions to replace are the expected ones", stop and send the names. Nothing has changed at that point.
- One job at a time. No publish, import or backup running. Not between 02:35 and 03:30 SGT.

## Part 1, fixes (seconds)
1. `1-check.sql` with `-At`: every line ok. It prints three counts, no names. The two photo rights counts must be 0.
2. `2-save-old.sql` with `-qAt > old-defs.sql`: last line must be `-- end`.
3. `bash run.sh trial | psql`: verify lines ok, then timed reads. Last line ROLLBACK. Stop if a read errors or takes over 3 seconds, and send the times.
4. Normal database backup, as before the ranking change.
5. `bash run.sh apply | psql`: last line COMMIT.
6. `bash run.sh validate | psql`: two ALTER TABLE lines. Nobody is blocked while it runs.
7. `4-verify.sql` with `-At`: every line ok.
Undo: `bash run.sh undo | psql`. Taste groups and suggestion records saved since are deleted with their tables.

## Part 2, meals (minutes)
A label for each dish, used by the meal picks on Home. Dish writes wait while it runs, reading does not.
1. `1-check.sql`, 2. `bash run.sh trial | psql` (send the times and the label count), 3. `bash run.sh apply | psql`, 4. `4-verify.sql`.
Undo: `bash run.sh undo | psql`.
Run it after any meal, food group or halal label change, because each of those rewrites labels for the dishes it touches.

## What part 1 covers
20261216180000, 20261218090000, 20261218140000 (the second one with that number), 20261218190000, 20261218193000, 20261219000100, 20261219000200, 20261224010000.

## What is left out on purpose
- The step in 20261218090000 that makes every private account public, and the three functions that would ignore the setting (`can_read_author_content`, `get_profile_card`, `find_public_profile_by_handle`). Tested: a private account's posts, picks, lists and counts stay hidden from visitors and from people who don't follow them.
- Functions live already has in a newer form (faster search, faster Home feed, meal reminders). They are patched, not replaced.
- The migration ledger is not touched. Two numbers were used twice, so the repository gets fixed first.

## Tested on a copy, Dec 31
Copy built from what live's records say, plus the three changes of Dec 31. Trial left no trace, apply and verify ok, undo put everything back. The app's own checks for each update pass. The copy has very few dishes, so speed on live's full catalog is not known until the trial.
