import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(__dirname, "../../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const up = read("supabase/migrations/20261202100000_search_dishes_cold_reads.sql");
const down = read("supabase/rollbacks/20261202100000_search_dishes_cold_reads.down.sql");
const smoke = read("supabase/smoke/search_dishes_cold_reads.sql");
const shipped = read("supabase/migrations/20261127140000_search_dishes_text_arms.sql");

test("near-match name reads use a GiST index that only they can pick", () => {
  assert.match(
    up,
    /create index idx_dishes_name_gist_trgm on public\.dishes\s+using gist \(\(name \|\| ''\) gist_trgm_ops\)/,
  );
  assert.match(down, /drop index public\.idx_dishes_name_gist_trgm/);
  // Both helpers filter on the index expression; the GIN index on name stays for the ILIKE read.
  assert.equal((up.match(/where \(d\.name \|\| ''\) % q/g) ?? []).length, 2);
  assert.match(up, /set pg_trgm\.similarity_threshold = '0\.6499999761581421'/);
  assert.match(shipped, /where d\.name % q/);
  assert.match(down, /where d\.name % q/);
});

test("the stall half of the tag arm reads the partial index, not one primary-key probe per dish", () => {
  assert.match(
    up,
    /create function app_private\.search_dish_tag_rows\(q text\)\s+returns table \(id text, rating_avg numeric\)/,
  );
  assert.match(up, /join public\.dishes d on d\.venue_id = v\.id/);
  assert.match(up, /cross join lateral app_private\.search_dish_tag_rows\(params\.query\) r/);
  assert.match(up, /order by r\.rating_avg desc, r\.id/);
  assert.match(up, /drop function app_private\.search_dish_tag_ids\(text\)/);
  assert.match(down, /drop function app_private\.search_dish_tag_rows\(text\)/);
  assert.match(down, /create function app_private\.search_dish_tag_ids\(q text\)/);
  assert.doesNotMatch(up, /security definer/i);
  assert.match(up, /set search_path = pg_catalog, public, extensions/);
  assert.match(
    up,
    /grant execute on function app_private\.search_dish_tag_rows\(text\) to anon, authenticated, service_role/,
  );
});

test("the patch replaces exactly the segment the earlier migration installed and rolls back by hash", () => {
  assert.match(up, /search_dishes unscoped text arms differ from the expected definition/);
  assert.match(up, /<> '600bba861457ddf41557e42e7241c350'/);
  assert.match(down, /<> '333f43ca093afe78b8520f263a3af7f5'/);
  assert.match(down, /search_dishes unscoped text arms differ from what this migration installed/);
});

test("smoke covers name order, near miss, hidden dishes, tags, a stall tag page and the index", () => {
  assert.match(up, /-- smoke: supabase\/smoke\/search_dishes_cold_reads\.sql/);
  for (const needle of [
    "Qvortexz Wok",
    "smoke-scr-hidden-1",
    "smoke-scr-vhidden-1",
    "smokescrtag",
    "smokescrfood",
    "smokescrcuis",
    "smokescrvtag",
    "idx_dishes_name_gist_trgm",
    "search_dish_tag_rows(params.query)",
    "generate_series(211, 260)",
  ]) {
    assert.ok(smoke.includes(needle), `smoke lacks ${needle}`);
  }
  // Rare words only: a common word such as "noodle" made the earlier smoke time out on prod.
  assert.doesNotMatch(smoke, /\b(noodle|chicken|rice)\b/i);
});
