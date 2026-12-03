import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(__dirname, "../../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const up = read("supabase/migrations/20261203100000_dish_search_table.sql");
const down = read("supabase/rollbacks/20261203100000_dish_search_table.down.sql");
const smoke = read("supabase/smoke/dish_search_table.sql");

test("the search copy holds only dishes the public can see, with the fields search reads", () => {
  assert.match(up, /create table app_private\.dish_search \(/);
  assert.match(up, /dish_id text primary key references public\.dishes \(id\) on delete cascade/);
  for (const column of [
    "venue_name text not null",
    "tag_text text not null",
    "rating_avg numeric not null",
    "location public.geography",
  ]) {
    assert.ok(up.includes(column), `missing column ${column}`);
  }
  assert.match(
    up,
    /where public\.catalog_menu_is_displayable\(d\.menu_approved_for_display, d\.menu_rights_status, d\.menu_source_url\)\s+and d\.archived_at is null;/,
  );
  // One separator a query cannot contain keeps a single ILIKE equal to the four per-field ILIKEs.
  assert.match(up, /concat_ws\(\s+chr\(31\),\s+coalesce\(d\.food_type, ''\)/);
  assert.match(up, /coalesce\(v\.location, b\.location\) as location/);
});

test("nobody but the owner can read or write the copy", () => {
  assert.match(up, /alter table app_private\.dish_search enable row level security/);
  assert.match(up, /revoke all on table app_private\.dish_search from public, anon, authenticated/);
  assert.match(
    up,
    /revoke all on table app_private\.dish_search_rows from public, anon, authenticated/,
  );
  assert.doesNotMatch(up, /grant [a-z, ]+ on (table |function )?app_private\.dish_search/i);
  assert.match(smoke, /has_table_privilege\('anon', 'app_private\.dish_search', 'select'\)/);
});

test("sync is statement-level and set-based, so a 300k-row import is one refresh", () => {
  for (const trigger of [
    "trg_dish_search_after_dish_insert",
    "trg_dish_search_after_dish_update",
    "trg_dish_search_after_venue_update",
    "trg_dish_search_after_building_update",
  ]) {
    assert.ok(up.includes(`create trigger ${trigger}`), `missing ${trigger}`);
    assert.ok(down.includes(`drop trigger ${trigger}`), `down keeps ${trigger}`);
  }
  assert.equal((up.match(/for each statement execute function/g) ?? []).length, 4);
  assert.doesNotMatch(up, /for each row/);
  // ids joined as a set; "= any(array)" was quadratic on a bulk update
  assert.doesNotMatch(up, /= any \(p_ids\)/);
  assert.match(up, /using \(select distinct unnest\(p_ids\) as id\) k/);
  // transition tables compared with EXCEPT, never joined (no statistics, nested loop)
  assert.doesNotMatch(up, /join old_rows/);
  assert.match(up, /\(select o\.id from old_rows o except select n\.id from new_rows n\)/);
  assert.match(up, /where \(dish_search\.\*\)::text is distinct from \(excluded\.\*\)::text/);
});

test("rebuild and drift check exist; down drops everything and declares the copy's rows", () => {
  assert.match(up, /create function app_private\.dish_search_rebuild\(\)/);
  assert.match(
    up,
    /create function app_private\.dish_search_drift\(\)\s+returns table \(missing bigint, extra bigint, stale bigint\)/,
  );
  assert.match(down, /^-- down-loses-data: /m);
  assert.match(down, /^-- expect-row-loss: app_private\.dish_search$/m);
  assert.match(down, /drop table app_private\.dish_search;/);
  assert.match(down, /drop view app_private\.dish_search_rows;/);
  assert.match(up, /^-- smoke: supabase\/smoke\/dish_search_table\.sql$/m);
  assert.match(smoke, /from app_private\.dish_search_drift\(\)/);
  assert.match(smoke, /^rollback;$/m);
});

test("nothing reads the copy yet: search_dishes is untouched in step 1", () => {
  assert.doesNotMatch(up, /function public\.search_dishes|app_private\.search_dish_/);
});
