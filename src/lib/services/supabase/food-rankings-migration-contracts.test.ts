// Source contracts for the food rankings migration (20261228090000). The behaviour is checked by
// its smoke file and by foodRanking.behaviour.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file: string) => readFileSync(file, "utf8");
const migration = read("supabase/migrations/20261228090000_food_rankings.sql");
const code = migration.replace(/--.*$/gm, "");
const rollback = read("supabase/rollbacks/20261228090000_food_rankings.down.sql");

const TABLES = [
  "food_rankings",
  "food_ranking_styles",
  "food_ranking_style_values",
  "food_ranking_settings",
  "food_ranking_likes",
];
const WRITES = [
  "save_food_ranking",
  "set_food_ranking_like",
  "save_food_ranking_style",
  "delete_food_ranking_style",
  "save_food_ranking_style_values",
  "set_food_ranking_default_view",
];
const READS = ["get_food_portfolio_rankings", "get_food_ranking"];

/** The text of one function, from its name to the end of its body. */
function body(name: string) {
  const start = code.indexOf(`create or replace function ${name}(`);
  assert.ok(start >= 0, `${name} is missing`);
  return code.slice(start, code.indexOf("\n$$;", start));
}

test("the runner wraps the file, and there is a smoke and a down file", () => {
  assert.match(migration, /^-- smoke: supabase\/smoke\/food_rankings\.sql/m);
  assert.doesNotMatch(migration, /^\s*(begin|commit);/im);
  assert.doesNotMatch(rollback, /^\s*(begin|commit);/im);
});

test("the tables are closed: row security on, no policies, only the service role", () => {
  for (const table of TABLES) {
    assert.match(code, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(rollback, new RegExp(`drop table if exists public\\.${table};`));
  }
  assert.doesNotMatch(code, /create policy/i);
  assert.doesNotMatch(
    code,
    /grant [^;]*on table public\.food_rank[^;]*to[^;]*(anon|authenticated)/,
  );
});

test("guests can read rankings but not write; every RPC has a rate rule and is undone", () => {
  for (const name of [...WRITES, ...READS]) {
    const grant = code.match(
      new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to ([^;]+);`),
    )?.[1];
    assert.equal(
      grant,
      READS.includes(name) ? "anon, authenticated, service_role" : "authenticated, service_role",
    );
    const anonCap = READS.includes(name) ? "60" : "null";
    assert.match(code, new RegExp(`\\('rpc/${name}', ${anonCap}, \\d+, `));
    assert.ok(rollback.includes(`'rpc/${name}'`), `${name} keeps its rate rule after down`);
    assert.match(rollback, new RegExp(`drop function if exists public\\.${name}\\(`));
    assert.match(rollback, new RegExp(`drop function if exists app_private\\.${name}\\(`));
  }
});

test("every writer takes the person's lock, after the posts it needs", () => {
  const lock = "pg_advisory_xact_lock(hashtextextended('portfolio_picks:' ||";
  for (const name of [
    "save_food_ranking",
    "set_portfolio_pick",
    "remove_portfolio_pick",
    "save_food_ranking_style",
    "delete_food_ranking_style",
    "save_food_ranking_style_values",
    "set_food_ranking_default_view",
    "drop_portfolio_picks_for_post",
    "drop_portfolio_picks_for_moderation",
    "mirror_food_ranking_best",
  ]) {
    assert.ok(body(`app_private.${name}`).includes(lock), `${name} takes no lock`);
  }
  for (const name of ["save_food_ranking", "set_portfolio_pick"]) {
    const text = body(`app_private.${name}`);
    assert.ok(text.indexOf("for share") > 0 && text.indexOf("for share") < text.indexOf(lock));
  }
});

test("the best of a food is written from the ranking only, so nothing loops", () => {
  assert.doesNotMatch(code, /create trigger [^;]*on public\.portfolio_picks/);
  assert.equal(
    code.match(/execute function app_private\.mirror_food_ranking_best\(\)/g)?.length,
    3,
  );
});

test("the alert is one insert per table, once per follower, author, food and Singapore day", () => {
  const alert = body("app_private.announce_food_ranking");
  assert.doesNotMatch(alert, /\bloop\b/i);
  assert.match(alert, /f\.status = 'approved'/);
  assert.match(alert, /not app_private\.app_user_block_exists\(f\.follower_id, p_user\)/);
  assert.match(alert, /not app_private\.account_is_deactivated\(f\.follower_id\)/);
  assert.match(alert, /app_private\.account_is_deactivated\(p_user\)/);
  assert.match(alert, /coalesce\(np\.social_activity, true\)/);
  assert.match(alert, /from user_push_tokens/);
  assert.match(alert, /if v_dishes < 5 then/);
  assert.equal(alert.match(/do nothing/g)?.length, 2);
  assert.match(code, /unique index if not exists activity_events_top_picks_once_a_day/);
  assert.match(alert, /'\/portfolio\?food=' \|\| app_private\.url_encode\(/);
});

test("the alert is a new social category, so the worker's opt-out, quiet hours and cap apply", () => {
  assert.match(code, /'social_new_dishes_digest',\s*'social_top_picks'/);
  assert.match(code, /'new_dishes_digest',\s*'top_picks'/);
  assert.match(code, /'catalog_correction_resolved', 'top_picks'/);
  assert.match(rollback, /'social_new_dishes_digest'\s*\)\);/, "down restores the old list");
  const worker = read("supabase/functions/send-notifications/index.ts");
  assert.match(worker, /job\.category\.startsWith\("social_"\)/);
});

test("the alert's words: five openings, never the app's name or an order to tap", () => {
  const words = body("app_private.food_ranking_alert_text");
  assert.ok((words.match(/'first',/g)?.length ?? 0) >= 5);
  assert.doesNotMatch(words, /Hungry|\btap\b|bowls/i);
});
