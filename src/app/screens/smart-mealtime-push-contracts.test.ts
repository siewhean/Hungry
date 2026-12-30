import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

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
