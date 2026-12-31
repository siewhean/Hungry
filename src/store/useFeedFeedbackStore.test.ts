import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { MUTE_FOOD_TYPE_MS, SESSION_ACTION_LIMIT } from "@/features/discover/personalFeedback";
import {
  IMPRESSION_COOLDOWN_MS,
  IMPRESSION_FATIGUE_WINDOW_MS,
  useFeedFeedbackStore,
} from "./useFeedFeedbackStore";

beforeEach(() => useFeedFeedbackStore.getState()._reset());

test("session actions keep only the latest ones", () => {
  const { recordSessionAction } = useFeedFeedbackStore.getState();
  for (let index = 0; index < SESSION_ACTION_LIMIT + 4; index += 1) {
    recordSessionAction(`dish-${index}`, "open", 1_000 + index);
  }
  const actions = useFeedFeedbackStore.getState().sessionActions;
  assert.equal(actions.length, SESSION_ACTION_LIMIT);
  assert.equal(actions[0]?.dishId, "dish-4");
  assert.equal(actions.at(-1)?.dishId, `dish-${SESSION_ACTION_LIMIT + 3}`);
});

test("muting a food type lower-cases it and lasts 30 days", () => {
  useFeedFeedbackStore.getState().muteFoodType("  Laksa ", 5_000);
  assert.deepEqual(useFeedFeedbackStore.getState().mutedFoodTypes, [
    { foodType: "laksa", until: 5_000 + MUTE_FOOD_TYPE_MS },
  ]);
});

test("muting the same food type again restarts the 30 days instead of duplicating it", () => {
  const { muteFoodType } = useFeedFeedbackStore.getState();
  muteFoodType("laksa", 1_000);
  muteFoodType("LAKSA", 9_000);
  const muted = useFeedFeedbackStore.getState().mutedFoodTypes;
  assert.equal(muted.length, 1);
  assert.equal(muted[0]?.until, 9_000 + MUTE_FOOD_TYPE_MS);
});

test("muting drops food types that already ended", () => {
  const { muteFoodType } = useFeedFeedbackStore.getState();
  muteFoodType("satay", 0);
  muteFoodType("laksa", MUTE_FOOD_TYPE_MS + 10);
  assert.deepEqual(
    useFeedFeedbackStore.getState().mutedFoodTypes.map((item) => item.foodType),
    ["laksa"],
  );
});

test("an empty food type is ignored", () => {
  useFeedFeedbackStore.getState().muteFoodType("   ");
  assert.deepEqual(useFeedFeedbackStore.getState().mutedFoodTypes, []);
});

test("muted food types and pinned popular dishes are kept on the device; this visit's actions are not", () => {
  const options = useFeedFeedbackStore.persist.getOptions();
  const saved = options.partialize?.({
    ...useFeedFeedbackStore.getState(),
    mutedFoodTypes: [{ foodType: "laksa", until: 1 }],
    favouriteFoodStyleIds: ["satay"],
    recentImpressions: { d1: { count: 1, lastSeenAt: 10 } },
    sessionActions: [{ dishId: "d1", kind: "open", at: 1 }],
  });
  assert.deepEqual(saved, {
    mutedFoodTypes: [{ foodType: "laksa", until: 1 }],
    favouriteFoodStyleIds: ["satay"],
    recentImpressions: { d1: { count: 1, lastSeenAt: 10 } },
    sessionIntents: [],
    snoozedDishIds: {},
    snoozeScopeByDishId: {},
  });
});

test("a different account starts with no muted food types and no session actions", async () => {
  const { useSessionStore } = await import("./useSessionStore");
  useFeedFeedbackStore.getState().muteFoodType("laksa");
  useFeedFeedbackStore.getState().recordSessionAction("d1", "save");
  useSessionStore.getState().signOut();
  assert.deepEqual(useFeedFeedbackStore.getState().mutedFoodTypes, []);
  assert.deepEqual(useFeedFeedbackStore.getState().sessionActions, []);
  assert.deepEqual(useFeedFeedbackStore.getState().favouriteFoodStyleIds, []);
});

test("a popular dish can be pinned to Home and unpinned again", () => {
  const { toggleFavouriteFoodStyle } = useFeedFeedbackStore.getState();
  toggleFavouriteFoodStyle("laksa");
  toggleFavouriteFoodStyle("satay");
  assert.deepEqual(useFeedFeedbackStore.getState().favouriteFoodStyleIds, ["laksa", "satay"]);
  toggleFavouriteFoodStyle("laksa");
  assert.deepEqual(useFeedFeedbackStore.getState().favouriteFoodStyleIds, ["satay"]);
});

test("resetting on sign-out also clears the pinned popular dishes", () => {
  useFeedFeedbackStore.getState().toggleFavouriteFoodStyle("laksa");
  useFeedFeedbackStore.getState()._reset();
  assert.deepEqual(useFeedFeedbackStore.getState().favouriteFoodStyleIds, []);
});

test("recordRailImpressions deduplicates, respects cooldown, and prunes after 48h", () => {
  const { recordRailImpressions } = useFeedFeedbackStore.getState();
  recordRailImpressions(["d1", "d1", "d2"], 1_000);
  assert.deepEqual(useFeedFeedbackStore.getState().recentImpressions, {
    d1: { count: 1, lastSeenAt: 1_000 },
    d2: { count: 1, lastSeenAt: 1_000 },
  });

  // Inside 5-min cooldown: count does not increment.
  recordRailImpressions(["d1"], 1_000 + IMPRESSION_COOLDOWN_MS - 1);
  assert.equal(useFeedFeedbackStore.getState().recentImpressions.d1?.count, 1);

  // After cooldown: count increments.
  recordRailImpressions(["d1"], 1_000 + IMPRESSION_COOLDOWN_MS + 1);
  assert.equal(useFeedFeedbackStore.getState().recentImpressions.d1?.count, 2);

  // After 48h: old records are pruned.
  const later = 1_000 + IMPRESSION_COOLDOWN_MS + IMPRESSION_FATIGUE_WINDOW_MS + 10;
  recordRailImpressions(["d3"], later);
  assert.equal(useFeedFeedbackStore.getState().recentImpressions.d1, undefined);
  assert.equal(useFeedFeedbackStore.getState().recentImpressions.d2, undefined);
  assert.deepEqual(useFeedFeedbackStore.getState().recentImpressions.d3, {
    count: 1,
    lastSeenAt: later,
  });
});

test("recordSearchIntent and snoozeDishForToday respect allowSearchHistory and expiry", async () => {
  const {
    IMPRESSION_COOLDOWN_MS: cooldownMs,
    IMPRESSION_FATIGUE_WINDOW_MS: windowMs,
    MAX_IMPRESSION_COUNT,
    MAX_RECENT_IMPRESSIONS,
    MAX_SESSION_INTENTS,
    SNOOZE_DISH_MS,
  } = await import("./useFeedFeedbackStore");
  const { useUIStore } = await import("./useUIStore");
  assert.ok(cooldownMs > 0 && windowMs > 0);
  assert.equal(MAX_RECENT_IMPRESSIONS, 120);
  assert.equal(MAX_IMPRESSION_COUNT, 5);
  assert.equal(MAX_SESSION_INTENTS, 20);

  useFeedFeedbackStore.getState()._reset();

  useUIStore.setState({ allowSearchHistory: true });
  useFeedFeedbackStore.getState().recordSearchIntent({
    query: "old",
    source: "search_query",
    weight: 1,
    createdAt: "2020-01-01T00:00:00.000Z",
  });
  useFeedFeedbackStore.getState().recordSearchIntent({
    query: "laksa",
    source: "search_query",
    weight: 1,
  });
  assert.equal(useFeedFeedbackStore.getState().sessionIntents.length, 1);

  useUIStore.setState({ allowSearchHistory: false });
  useFeedFeedbackStore.getState().recordSearchIntent({
    query: "satay",
    source: "search_query",
    weight: 1,
  });
  assert.equal(useFeedFeedbackStore.getState().sessionIntents.length, 1);
  useFeedFeedbackStore.getState().clearSessionIntents();
  assert.equal(useFeedFeedbackStore.getState().sessionIntents.length, 0);

  useFeedFeedbackStore.getState().snoozeDishForToday("");
  useFeedFeedbackStore.getState().snoozeDishForToday("d1", 1_000_000);
  useFeedFeedbackStore.getState().snoozeDishForToday("d2", 1_000_000 + SNOOZE_DISH_MS + 100);
  assert.equal(useFeedFeedbackStore.getState().snoozedDishIds.d1, undefined);
  assert.ok(useFeedFeedbackStore.getState().snoozedDishIds.d2 > 1_000_000);

  // Retain active snooze and trim recentImpressions past MAX_RECENT_IMPRESSIONS (120).
  useFeedFeedbackStore.getState().snoozeDishForToday("d3", 1_000_000 + SNOOZE_DISH_MS + 200);
  assert.ok(useFeedFeedbackStore.getState().snoozedDishIds.d2 > 1_000_000);
  useFeedFeedbackStore.getState().recordRailImpressions([]);
  const many = Array.from({ length: 130 }, (_, idx) => `trim-${idx}`);
  useFeedFeedbackStore.getState().recordRailImpressions(many, 2_000_000);
  assert.equal(Object.keys(useFeedFeedbackStore.getState().recentImpressions).length, 120);
});

test("a dish put off for this meal comes back at the next Singapore meal time, one for today later", () => {
  const store = useFeedFeedbackStore.getState();
  useFeedFeedbackStore.setState({ snoozedDishIds: {}, snoozeScopeByDishId: {} });
  const noon = Date.parse("2026-12-27T12:00:00+08:00");
  store.snoozeDishForThisMeal("  ", noon);
  store.snoozeDishForToday("today", noon);
  store.snoozeDishForThisMeal("meal", noon);
  const atNoon = useFeedFeedbackStore.getState();
  assert.equal(atNoon.snoozedDishIds.meal, Date.parse("2026-12-27T17:00:00+08:00"));
  assert.deepEqual(atNoon.snoozeScopeByDishId, { today: "today_24h", meal: "this_meal" });

  const evening = Date.parse("2026-12-27T19:00:00+08:00");
  store.snoozeDishForThisMeal("late", evening);
  assert.deepEqual(Object.keys(useFeedFeedbackStore.getState().snoozedDishIds).sort(), [
    "late",
    "today",
  ]);
  store.snoozeDishForToday("more", evening);
  assert.equal(useFeedFeedbackStore.getState().snoozeScopeByDishId.late, "this_meal");
});
