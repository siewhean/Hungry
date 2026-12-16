# Hide dishes listed twice at one stall (Dec 16)

The spreadsheet lists some dishes twice at the same stall, for example "Veggie Delite" and
"Veggie Delite™" at every Subway. dedupe_trial.sql shows what would be hidden and undoes itself;
dedupe_apply.sql hides the extra copies (archived_at + menu_approved_for_display = false) and
publishes; dedupe_rollback.sql restores the old values from app_private.dish_dedupe_backup_20261216.
