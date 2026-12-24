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
  const signature = (sql: string) => sql.slice(0, sql.indexOf("as $$"));
  assert.equal(signature(picks), signature(functionBody(previous, publicHeader)));
});

test("ranking skips row security but hands back only ids and scores", () => {
  assert.match(ranking, /security definer/);
  assert.match(ranking, /returns table \(dish_id text, match_score double precision\)/);
  assert.doesNotMatch(ranking, /auth\.uid|user_favourite_dishes/);
});

test("the caller's own row security decides which ranked dishes are shown", () => {
  assert.match(picks, /security invoker/);
  assert.match(
    picks,
    /cross join lateral \([\s\S]*from dishes d\s+join venues v[\s\S]*offset 0\s+\) as card/,
  );
  assert.match(picks, /order by ranked\.position\s+limit greatest\(coalesce\(p_limit, 20\), 1\)/);
});

test("the rollback restores the previous function word for word and drops the helper", () => {
  assert.equal(functionBody(down, publicHeader), functionBody(previous, publicHeader));
  assert.match(down, /drop function app_private\.rank_taste_recommendation_dishes\(/);
});
