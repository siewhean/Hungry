// Source contracts for the cross-user visibility & integrity migration (20261216180000).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file: string) => readFileSync(file, "utf8");
const migration = read(
  "supabase/migrations/20261216180000_cross_user_visibility_and_integrity_fixes.sql",
);
const rollback = read(
  "supabase/rollbacks/20261216180000_cross_user_visibility_and_integrity_fixes.down.sql",
);
const smoke = read("supabase/smoke/cross_user_visibility_and_integrity_fixes.sql");
const allowlist = read("supabase/rate-limit-allowlist.json");

test("20261216180000 has smoke header, no transaction control, and matching rollback", () => {
  assert.match(
    migration,
    /^-- smoke: supabase\/smoke\/cross_user_visibility_and_integrity_fixes\.sql/m,
  );
  assert.doesNotMatch(migration, /^\s*(begin|commit);/im);
  assert.doesNotMatch(rollback, /^\s*(begin|commit);/im);
  assert.match(rollback, /-- down-loses-data:/);
  assert.match(smoke, /anon_entry_summary/);
  assert.match(smoke, /has_anon_deactivated_review_policy/);
});

test("restores anon execute on R32/R42 catalog helpers and allowlists them", () => {
  for (const fn of [
    "catalog_discovery_candidate_venues_r42",
    "catalog_entity_has_whole_hold_r32",
    "dish_is_consumer_publishable_r32",
    "effective_availability_valid_until_r32",
  ]) {
    assert.match(
      migration,
      new RegExp(`grant execute on function public\\.${fn}[\\s\\S]*?to anon, authenticated;`),
    );
    assert.match(allowlist, new RegExp(`"${fn}"`));
  }
});

test("fixes review-media thumb_path signing, orphan purge, anon deactivated reviews & archived dish reviews", () => {
  assert.match(migration, /rp\.storage_path = objects\.name or rp\.thumb_path = objects\.name/);
  assert.match(migration, /rp\.storage_path = o\.name or rp\.thumb_path = o\.name/);
  assert.match(migration, /create policy reviews_select_hide_deactivated_anon/);
  assert.match(migration, /create or replace function app_private\.review_dish_display/);
  assert.match(migration, /left join lateral app_private\.review_dish_display\(p\.dish_id\)/);
});

test("restores sold_out & featured ordering, portfolio/leaderboard fixes, blocks & handle lookup", () => {
  assert.match(migration, /'sold_out' = any\(coalesce\(d\.availability_flags/);
  assert.match(migration, /'featured' = any\(coalesce\(d\.availability_flags/);
  assert.match(
    migration,
    /public\.catalog_display_image_url\(\s*d\.image_url, d\.media_approved_for_display/,
  );
  assert.match(migration, /'task'\)\s*\)\s*, 0\)/);
  assert.match(
    migration,
    /\(rank\(\) over \(order by s\.score desc, s\.user_id asc\)\)::integer as rank/,
  );
  assert.match(
    migration,
    /create or replace function public\.get_public_portfolio[\s\S]*?'owner_id', p\.owner_id/,
  );
  assert.match(
    migration,
    /create or replace function public\.get_public_portfolio[\s\S]*?language sql\s+volatile/,
  );
  assert.match(
    migration,
    /create or replace function app_private\.find_public_profile_by_handle[\s\S]*?not app_private\.account_is_deactivated\(up\.id\)/,
  );
  assert.match(migration, /create or replace function app_private\.get_dish_taste_rating_summary/);
});
