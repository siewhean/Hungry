import assert from "node:assert/strict";
import test from "node:test";

import {
  MEAL_SLOT_META,
  getCurrentMealSlot,
  matchesMealSlot,
  mealSlotForSingaporeHour,
} from "@/features/discover/mealTime";

test("mealSlotForSingaporeHour maps 24-hour SGT clock to 4 slots", () => {
  assert.equal(mealSlotForSingaporeHour(5), "breakfast");
  assert.equal(mealSlotForSingaporeHour(10), "breakfast");
  assert.equal(mealSlotForSingaporeHour(11), "lunch");
  assert.equal(mealSlotForSingaporeHour(16), "lunch");
  assert.equal(mealSlotForSingaporeHour(17), "dinner");
  assert.equal(mealSlotForSingaporeHour(21), "dinner");
  assert.equal(mealSlotForSingaporeHour(22), "supper");
  assert.equal(mealSlotForSingaporeHour(2), "supper");
  assert.equal(mealSlotForSingaporeHour(4), "supper");
});

test("MEAL_SLOT_META keeps SQL keywords <= 12 per slot so catalog_raw_dishes_page never truncates", () => {
  for (const slot of ["breakfast", "lunch", "dinner", "supper"] as const) {
    assert.ok(
      MEAL_SLOT_META[slot].keywords.length <= 12,
      `${slot} keywords exceeded 12: ${MEAL_SLOT_META[slot].keywords.length}`,
    );
  }
});

test("getCurrentMealSlot respects usualMealTimes within +-45 minutes in SGT", () => {
  // 16:30 SGT = 08:30 UTC
  const sgt1630 = new Date(Date.UTC(2026, 11, 18, 8, 30, 0));
  assert.equal(getCurrentMealSlot({ now: sgt1630 }), "lunch");
  assert.equal(getCurrentMealSlot({ now: sgt1630, usualMealTimes: { dinner: "17:00" } }), "dinner");
});

test("matchesMealSlot avoids false positives and blocks snacks/desserts at lunch & dinner", () => {
  assert.equal(
    matchesMealSlot({ dishName: "Salted Egg Crab", venueName: "Zi Char" }, undefined, "breakfast"),
    false,
  );
  assert.equal(
    matchesMealSlot({ dishName: "Korean Rice Cake", venueName: "Cafe" }, undefined, "lunch"),
    false,
  );
  assert.equal(
    matchesMealSlot({ dishName: "Korean Rice Cake", venueName: "Cafe" }, undefined, "dinner"),
    false,
  );
  assert.equal(
    matchesMealSlot(
      { dishName: "Homemade Pancake", venueName: "Munchi Pancakes" },
      undefined,
      "lunch",
    ),
    false,
  );
  assert.equal(
    matchesMealSlot(
      { dishName: "Katong Laksa", venueName: "328 Katong Laksa" },
      undefined,
      "lunch",
    ),
    true,
  );
  assert.equal(
    matchesMealSlot({ dishName: "Bak Kut Teh", venueName: "Song Fa" }, undefined, "dinner"),
    true,
  );
  assert.equal(
    matchesMealSlot({ dishName: "Roti Prata", venueName: "Al-Azhar" }, undefined, "supper"),
    true,
  );
});
