# Catalog clean up before the next publish (Jan 2, 2027)

1. `psql -X -v mode=trial -f fix.sql`: halal label off dishes that name pork or alcohol.
2. `psql -X -v mode=trial -f hide_copied.sql`: hides the double stalls and dishes copied in on Jan 1 to 2. Deletes nothing.

`mode=trial` ends in ROLLBACK and keeps nothing. `mode=apply` needs the owner's own yes and a fresh backup each time, then a publish.
Undo: `undo.sql` for 1, `hide_copied_undo.sql` for 2.
