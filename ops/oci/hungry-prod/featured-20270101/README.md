# Top 3 and Featured updates, run set

Three updates from PR 359 plus `20270101120000_featured_counts_stay_fresh`, which keeps the photo counts right after stalls, photos or labels change.

1. `shasum -a 256 -c SHA256SUMS`
2. `check.sql`: six lines ok. Any STOP means stop.
3. `bash run.sh trial` piped to psql: the last line is ROLLBACK, nothing is kept.
4. `bash run.sh apply` only after a backup and the owner's own yes. `bash run.sh undo` takes it back.
