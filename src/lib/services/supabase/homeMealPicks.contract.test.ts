import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(__dirname, "../../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const up = read("supabase/migrations/20261223150000_home_meal_picks.sql");
const down = read("supabase/rollbacks/20261223150000_home_meal_picks.down.sql");

test("the picks run as the owner, so every publication rule is spelled out", () => {
  const picks = up.slice(up.indexOf("create function public.get_home_meal_picks("));
  assert.match(picks, /security definer\s+set search_path = ''/);
  assert.match(picks, /coalesce\(v\.operating_status, 'open_permanently'\) = 'open_permanently'/);
  assert.match(picks, /app_private\.catalog_excluded_venues/);
  assert.match(picks, /h\.active and h\.hold_scope = 'whole_item' and h\.entity_type = 'venue'/);
  assert.match(picks, /where public\.dish_is_consumer_publishable_r32\(/);
  assert.doesNotMatch(up, /grant select on table app_private/);
  // The request rate limit writes a counter, which a stable function may not do.
  assert.match(picks, /language plpgsql\s+volatile/);
  assert.match(up, /'rpc\/get_home_meal_picks', 60, 90/);
});

test("the picks are meals for the hour, on sale and open to the public", () => {
  assert.match(up, /where r\.role = 'meal'\s+and r\.meals && v_meals\s+and d\.archived_at is null/);
  assert.match(up, /and not d\.merchant_draft/);
  assert.match(up, /merchant_normalize_availability_flag\(f\) = 'sold_out'/);
});

test("the app's parts of the day and the database's are the same hours", () => {
  for (const line of [
    "when v_hour >= 5 and v_hour < 11 then 'breakfast'",
    "when v_hour >= 11 and v_hour < 15 then 'lunch'",
    "when v_hour >= 15 and v_hour < 17 then 'tea'",
    "when v_hour >= 17 and v_hour < 22 then 'dinner'",
  ]) {
    assert.ok(up.includes(line), line);
  }
});

test("the rollback removes everything the migration adds", () => {
  for (const [, kind, name] of up.matchAll(
    /^create (table|function|trigger) ((?:app_private\.|public\.)?[a-z_]+)/gm,
  )) {
    assert.ok(down.includes(`drop ${kind} ${name}`), `${kind} ${name} is left behind`);
  }
});
