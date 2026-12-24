import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

const name = "20261224020000_taste_recommendations_rank_first";
const up = read(`supabase/migrations/${name}.sql`);
const down = read(`supabase/rollbacks/${name}.down.sql`);
const previous = read("supabase/migrations/20261218190000_taste_vectors_and_rpc_repair.sql");

const functionBody = (sql: string, header: string) => {
  const start = sql.indexOf(header);
  assert.notEqual(start, -1, `${header} is missing`);
  return sql.slice(start, sql.indexOf("\n$$;", start) + 4);
};

const publicHeader = "create or replace function public.get_taste_recommendations(";
const picks = functionBody(up, publicHeader);
const ranking = functionBody(up, "create function app_private.rank_taste_recommendation_dishes(");

test("the app calls taste picks exactly as before", () => {
  const signature = (sql: string) => sql.slice(0, sql.indexOf("language "));
  assert.equal(signature(picks), signature(functionBody(previous, publicHeader)));
  assert.match(picks, /volatile\s+security invoker\s+set search_path = public, extensions/);
});

test("ranking skips row security but hands back only ids and scores", () => {
  assert.match(ranking, /security definer/);
  assert.match(ranking, /returns table \(dish_id text, match_score double precision\)/);
  assert.doesNotMatch(ranking, /auth\.uid|user_favourite_dishes/);
});

test("a photo's rights are checked only for dishes that could still make the list", () => {
  const scoredAt = ranking.indexOf("scored as materialized");
  const photoAt = ranking.indexOf("public.catalog_display_image_url(");
  assert.ok(scoredAt > 0 && photoAt > scoredAt, "the photo check runs after the cut");
  assert.match(
    ranking,
    /where s\.score_without_photo >= coalesce\(\(select c\.score from cutoff c\)/,
  );
  assert.match(ranking, /cross join lateral \([\s\S]*where i\.id = s\.id\s+offset 0/);
});

test("the caller's own row security decides which ranked dishes are shown", () => {
  assert.match(picks, /shown as \([\s\S]*from dishes d\s+join venues v[\s\S]*limit v_limit/);
  assert.match(picks, /exit when cardinality\(v_dish_ids\) >= v_limit or v_ranked < v_keep/);
});

test("people who are not signed in can read stalls again", () => {
  assert.match(
    up,
    /grant execute on function public\.catalog_entity_has_whole_hold_r32\(text, text\) to anon;/,
  );
});

test("the rollback restores the previous function word for word and drops the helper", () => {
  assert.equal(functionBody(down, publicHeader), functionBody(previous, publicHeader));
  assert.match(down, /drop function app_private\.rank_taste_recommendation_dishes\(/);
});
