// Source contracts for the sorted reviews migration (20261229090000). The behaviour is checked by
// its smoke file and by savedAndReviews.behaviour.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file: string) => readFileSync(file, "utf8");
const migration = read("supabase/migrations/20261229090000_review_feed_sort_and_following.sql");
const code = migration.replace(/--.*$/gm, "");
const rollback = read("supabase/rollbacks/20261229090000_review_feed_sort_and_following.down.sql");
const FUNCTIONS = ["get_review_feed_sorted", "get_dish_rating_bars"];

test("both functions leave who sees what to row security, and can be rate limited", () => {
  assert.equal(code.match(/security invoker/g)?.length, 2);
  assert.doesNotMatch(code, /security definer/i);
  // The per-route limiter counts only functions that may write.
  assert.equal(code.match(/^volatile$/gm)?.length, 2);
  assert.equal(code.match(/set search_path = public, pg_temp/g)?.length, 2);
  for (const name of FUNCTIONS) {
    assert.match(code, new RegExp(`\\('rpc/${name}', 60, 120, `));
    assert.match(code, new RegExp(`revoke all on function public\\.${name}\\(`));
    assert.match(rollback, new RegExp(`drop function if exists public\\.${name}\\(`));
    assert.ok(rollback.includes(`'rpc/${name}'`), `${name} keeps its rate rule after down`);
  }
});

test("only the five written orders reach the query text; every value is a parameter", () => {
  assert.match(code, /not in \('newest', 'liked', 'nearest', 'highest', 'lowest'\)/);
  assert.match(code, /\$query\$, v_order\)/);
  assert.doesNotMatch(code, /\|\|\s*p_/);
});

test("Following means approved follows of the caller", () => {
  assert.match(code, /f\.follower_id = v_viewer and f\.status = 'approved'/);
  // Read first and compared by id, so only the followed people's reviews are looked at.
  assert.match(code, /r\.user_id = any \(\$2\)/);
});

test("the runner wraps the file, and there is a smoke and a down file", () => {
  assert.match(migration, /^-- smoke: supabase\/smoke\/review_feed_sort_and_following\.sql/m);
  assert.doesNotMatch(migration, /^\s*(begin|commit);/im);
  assert.doesNotMatch(rollback, /^\s*(begin|commit);/im);
});
