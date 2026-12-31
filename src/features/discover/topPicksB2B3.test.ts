import assert from "node:assert/strict";
import test from "node:test";

import { nextSingaporeMealBoundaryMs } from "@/features/discover/mealTime";
import {
  recordTopPickDishImpression,
  recordTopPicksExposure,
  recordTopPicksRefresh,
  resetTopPicksFeedback,
  TOP_PICK_DWELL_MS,
} from "@/features/discover/topPicksFeedback";
import { SNOOZE_DISH_MS, useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { useHomeVarietyStore } from "@/store/useHomeVarietyStore";
import type { Bite } from "@/lib/services/types";

const sgt = (iso: string) => Date.parse(`${iso}+08:00`);

test("B3: nextSingaporeMealBoundaryMs computes all SGT meal boundaries accurately", () => {
  const cases: [string, string][] = [
    ["2026-12-27T04:59:00", "2026-12-27T05:00:00"],
    ["2026-12-27T05:00:00", "2026-12-27T11:00:00"],
    ["2026-12-27T10:59:00", "2026-12-27T11:00:00"],
    ["2026-12-27T11:00:00", "2026-12-27T17:00:00"],
    ["2026-12-27T16:59:00", "2026-12-27T17:00:00"],
    ["2026-12-27T17:00:00", "2026-12-27T22:00:00"],
    ["2026-12-27T21:59:00", "2026-12-27T22:00:00"],
    ["2026-12-27T22:00:00", "2026-12-28T00:00:00"],
    ["2026-12-27T23:59:00", "2026-12-28T00:00:00"],
    ["2026-12-28T00:00:00", "2026-12-28T05:00:00"],
  ];
  for (const [nowIso, expectedIso] of cases) {
    assert.equal(nextSingaporeMealBoundaryMs(sgt(nowIso)), sgt(expectedIso), nowIso);
  }
});

test("B3: useFeedFeedbackStore preserves 24h snooze alongside next-meal-boundary snooze", () => {
  const store = useFeedFeedbackStore.getState();
  store._reset();
  const now = sgt("2026-12-27T10:30:00");

  store.snoozeDishForThisMeal("dish-meal", now);
  store.snoozeDishForToday("dish-day", now);

  const after = useFeedFeedbackStore.getState();
  assert.equal(after.snoozedDishIds["dish-meal"], sgt("2026-12-27T11:00:00"));
  assert.equal(after.snoozeScopeByDishId["dish-meal"], "this_meal");
  assert.equal(after.snoozedDishIds["dish-day"], now + SNOOZE_DISH_MS);
  assert.equal(after.snoozeScopeByDishId["dish-day"], "today_24h");
  store._reset();
});

test("B2: dwell constant is 2000ms, impressions never create dislikes, and refresh only penalises viewed dishes", () => {
  assert.equal(TOP_PICK_DWELL_MS, 2000);
  resetTopPicksFeedback();
  useHomeVarietyStore.setState({ recentShownIds: [], repeatedSkipCounts: {} });

  const makeBite = (id: string) =>
    ({
      id: `bite-${id}`,
      dishId: id,
      dishName: `Dish ${id}`,
      venueId: `v-${id}`,
      venueName: "Stall",
      buildingId: "b",
      buildingName: "B",
      price: 5,
      rating: 4.5,
      distanceMeters: 200,
    }) as Bite;

  const b1 = makeBite("d1");
  const b2 = makeBite("d2");
  // Deduplicates impressions per slate+dish.
  assert.equal(recordTopPickDishImpression("s1", b1, 0), true);
  assert.equal(recordTopPickDishImpression("s1", b1, 0), false);
  // Passive load/exposure never triggers repeated skips.
  recordTopPicksExposure("s2", [b1, b2], new Map());
  recordTopPicksExposure("s3", [b1, b2], new Map());
  assert.deepEqual(useHomeVarietyStore.getState().repeatedSkipCounts, {});

  // Explicit refresh penalises ONLY the viewed dish (d1), never unviewed d2.
  recordTopPicksRefresh("r1", ["d1"]);
  recordTopPicksRefresh("r2", ["d1"]);
  recordTopPicksRefresh("r3", ["d1"]);
  assert.deepEqual(useHomeVarietyStore.getState().repeatedSkipCounts, { d1: 3 });
});
