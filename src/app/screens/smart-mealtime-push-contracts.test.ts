import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PUSH_LEAD_MINUTES } from "@/features/onboarding/mealTimes";

const read = (path: string) => readFileSync(path, "utf8");
const MIGRATION = "supabase/migrations/20261216230000_smart_mealtime_push.sql";

test("the meal picks push arrives when onboarding says it will", () => {
  const migration = read(MIGRATION);
  assert.equal(PUSH_LEAD_MINUTES, 45);
  assert.match(migration, /p_lead interval default interval '45 minutes'/);
  assert.match(migration, /app_private\.mealtime_push_due\(up\.meal_times ->> p_meal, v_local\)/);
});

test("the meal picks push reads the taste columns that exist", () => {
  const migration = read(MIGRATION);
  // user_taste_vectors and dish_taste_vectors name the column "vector"; taste_vector made every
  // run fail, which stopped the worker before it sent any push.
  const enqueue = migration.slice(
    migration.indexOf("create or replace function public.enqueue_mealtime_notifications"),
  );
  assert.doesNotMatch(enqueue.slice(0, enqueue.indexOf("$$;")), /\.taste_vector\b/);
  assert.match(migration, /dtv\.vector operator\(extensions\.<=>\) u\.user_vector/);
});

test("the meal pick fits the diner and does not repeat", () => {
  const migration = read(MIGRATION);
  // Only lunch and dinner, as the app's preview says.
  assert.match(migration, /if p_meal not in \('lunch', 'dinner'\) then\s+return 0;/);
  // Diet comes from the catalog card and the dish's halal status; dishes has no dietary_flags.
  assert.doesNotMatch(migration, /source\.dietary_flags|source\.meal_slots/);
  assert.match(migration, /@> array_remove\(u\.dietary_preferences, 'halal'\)/);
  assert.match(migration, /u\.max_dish_budget is null or d\.price <= u\.max_dish_budget/);
  assert.match(migration, /f\.dismissed_until > now\(\) or f\.evidence < 0/);
  assert.match(migration, /recent\.created_at >= now\(\) - interval '7 days'/);
  assert.match(migration, /recent\.dish_id = d\.id or recent\.stall_id = d\.venue_id/);
  // A visit in the last three hours skips the pick, not any visit that day.
  assert.match(migration, /coalesce\(ad\.last_seen_at, ad\.first_seen_at\) >= now\(\) - interval '3 hours'/);
});

test("meal picks back off and pause when they are not opened", () => {
  const migration = read(MIGRATION);
  assert.match(migration, /d\.unopened_streak >= 10\s+and not d\.opened_recently/);
  assert.match(migration, /d\.unopened_streak >= 5 and d\.sent_last_36h/);
  assert.match(migration, /'We''ll pause meal picks for now'/);
  assert.match(migration, /new\.mealtime_auto_paused_at := null;\s+new\.mealtime_count_from := now\(\);/);
  // No diet words on the lock screen (App Store 4.5.4).
  const body = migration.slice(migration.indexOf("' idea: '"), migration.indexOf("concat('https://usehungry.com/dish/'"));
  assert.doesNotMatch(body, /halal|vegetarian|dietary/i);
});

test("the dispatch check accepts the meal pick body with the area at the end", () => {
  const migration = read(MIGRATION);
  assert.match(
    migration,
    /starts_with\(j\.body, concat\(dc\.venue_name, ' · S\$', to_char\(d\.price,'FM999990\.00'\), ' · '\)\)/,
  );
});

test("each kind of push has its own Android channel on the phone and in the worker", () => {
  const worker = read("supabase/functions/send-notifications/index.ts");
  const push = read("src/lib/notifications/push.ts");
  for (const id of ["meal-picks", "weekly-picks", "social"]) {
    assert.match(push, new RegExp(`\\{ id: "${id}", name: "`));
    assert.match(worker, new RegExp(`: "${id}"`));
  }
  assert.match(push, /for \(const channel of ANDROID_NOTIFICATION_CHANNELS\)/);
  assert.match(worker, /channelId: ANDROID_CHANNELS\[job\.category\] \?\? ANDROID_CHANNEL_ID/);
});

test("the app refreshes its last visit often enough for the three hour rule", () => {
  const store = read("src/store/useLifecycleStore.ts");
  assert.match(store, /export const APP_OPEN_REFRESH_MS = 30 \* 60 \* 1000;/);
  assert.match(store, /if \(!snapshot \|\| !firstToday\) return;/);
});

test("Android builds add Firebase only when the config file is supplied", () => {
  const appGradle = read("android/app/build.gradle");
  assert.match(appGradle, /if \(file\("google-services\.json"\)\.exists\(\)\)/);
  assert.match(read("android/build.gradle"), /com\.google\.gms:google-services/);
  assert.match(read("scripts/configure-eas-native-profile.mjs"), /env\.GOOGLE_SERVICES_JSON/);
  assert.match(read(".gitignore"), /android\/app\/google-services\.json/);
});
