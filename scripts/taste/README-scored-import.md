# Scored taste import

Imports a scored taste evaluation pack (batches answered by a model, one `{k, s, c}` per archetype) into
`public.dish_taste_vectors` with the scorer's values unchanged. It does not use the dessert guardrail or the
modifier shifts of `import-archetype-responses.mjs`, which lower scores on savoury dishes whose names contain
words such as "cake" or "beancurd".

1. Generate the SQL (reads files only, never connects to a database):

   ```
   node scripts/taste/import-scored-archetypes.mjs --pack <pack dir> --manifest <manifest.json> \
     --out <empty dir outside the repo> --label manual_llm_pack_YYYYMMDD
   ```

   Newest copy of a batch wins; an archetype is dropped when copies of its batch disagree by more than 3 points
   on any axis, when its key is not in that batch, or when its confidence is below 0.7. `summary.json` has the counts.

2. Before applying: check free disk on the database host, that no catalog publish or taste tagging is running,
   and that migration 20261218190000 (the trigger that fills `vector`) is live. `apply.sql` refuses to run without
   the trigger and refuses a label that was used before.

3. Apply (one transaction): `ssh <vm> 'docker exec -i hungry-prod-db psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 -f -' < apply.sql`

   It locks the table against writers, saves every row it will replace (or notes that it was missing) in
   `rollback_archive.taste_import_<label>`, then writes only dishes that are unarchived, not merchant drafts, and
   either have no row or have confidence below 0.7 with source `default`, `category_baseline` or `claude_tagging_v1`.

4. Undo with the same command and `undo.sql`. It restores replaced rows and deletes inserted ones, only where the
   row still carries this label. The backup table stays for audit.
