import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

test("20261218090000 migration has smoke header, rollback, and no transaction control", () => {
  const migration = read(
    "supabase/migrations/20261218090000_visibility_public_accounts_and_pdpa.sql",
  );
  const rollback = read(
    "supabase/rollbacks/20261218090000_visibility_public_accounts_and_pdpa.down.sql",
  );
  const smoke = read("supabase/smoke/visibility_public_accounts_and_pdpa.sql");

  assert.match(migration, /-- smoke: supabase\/smoke\/visibility_public_accounts_and_pdpa\.sql/);
  assert.doesNotMatch(migration, /^\s*(begin|commit)\s*;/im);
  assert.match(rollback, /-- down-loses-data:/);
  assert.match(smoke, /set local role anon/);
});

test("20261218090000 grants anon execute on app_private portfolio helpers and enforces public accounts", () => {
  const migration = read(
    "supabase/migrations/20261218090000_visibility_public_accounts_and_pdpa.sql",
  );

  assert.match(
    migration,
    /grant execute on function app_private\.get_portfolio_picks\(uuid\) to anon/,
  );
  assert.match(
    migration,
    /grant execute on function app_private\.get_portfolio_diary\(uuid, integer, timestamptz, uuid\) to anon/,
  );
  assert.match(
    migration,
    /grant execute on function app_private\.get_food_portfolio_stalls\(uuid, integer\) to anon/,
  );
  assert.match(migration, /set account_visibility = 'public'/);
  assert.match(migration, /false as is_private/);
});

test("20261218090000 reconciles speed_round5 with sold_out, closed_until, and PDPA export mascot tables", () => {
  const migration = read(
    "supabase/migrations/20261218090000_visibility_public_accounts_and_pdpa.sql",
  );

  assert.match(migration, /''sold_out'' = any\(coalesce\(d\.availability_flags/);
  assert.match(migration, /''featured'' = any\(coalesce\(d\.availability_flags/);
  assert.match(migration, /not app_private\.account_is_deactivated\(r\.user_id\)/);
  assert.match(migration, /not app_private\.review_is_moderation_hidden\(r\.id\)/);
  assert.match(migration, /p\.visibility = 'followers_only'/);
  assert.match(migration, /new\.closed_until is not null and new\.closed_until > now\(\)/);
  assert.match(migration, /'mascotDishTries'/);
  assert.match(migration, /'mascotCostumes'/);
  assert.match(migration, /'tasteEvalSessions'/);
});
