-- Down migration for 20261218090000_visibility_public_accounts_and_pdpa.sql
-- down-loses-data: revokes anon execute grants on app_private portfolio helpers; account_visibility rows updated to public are not reverted

revoke execute on function app_private.get_portfolio_picks(uuid) from anon;
revoke execute on function app_private.get_portfolio_diary(uuid, integer, timestamptz, uuid) from anon;
revoke execute on function app_private.get_food_portfolio_stalls(uuid, integer) from anon;
