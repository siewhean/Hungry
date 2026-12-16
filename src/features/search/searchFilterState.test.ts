import assert from "node:assert/strict";
import test from "node:test";

import {
  NO_OPEN_FOOD_GROUP,
  appliedFilterCount,
  appliedFilterSummary,
  dietaryFlagsForFilters,
  expandedFoodGroup,
  planTasteRail,
  withinPriceCap,
  type TasteRailInput,
} from "@/features/search/searchFilterState";

const base: TasteRailInput = {
  mode: "dishes",
  inPlace: false,
  openNow: false,
  filters: [],
  foodTypes: [],
  parsedDietary: [],
  preferences: [],
};

test("dietary chips map to their dish flags, once each", () => {
  assert.deepEqual(dietaryFlagsForFilters(["Halal", "Vegetarian", "Vegan"]), [
    "halal",
    "vegetarian",
    "vegan",
  ]);
  assert.deepEqual(dietaryFlagsForFilters(["Under S$6", "Noodles", "Japanese"]), []);
});

test("the taste rail keeps to the Vegetarian and Vegan chips, not only typed words", () => {
  const vegetarian = planTasteRail({ ...base, filters: ["Vegetarian"] });
  assert.equal(vegetarian.show, true);
  assert.deepEqual(vegetarian.dietary, ["vegetarian"]);

  const vegan = planTasteRail({ ...base, filters: ["Vegan"], preferences: ["nut_free"] });
  assert.deepEqual(vegan.dietary, ["nut_free", "vegan"]);

  // Saved preferences, typed words and chips merge without repeats.
  const merged = planTasteRail({
    ...base,
    filters: ["Vegetarian"],
    parsedDietary: ["vegetarian", "pork_free"],
    preferences: ["vegetarian"],
  });
  assert.deepEqual(merged.dietary, ["vegetarian", "pork_free"]);
});

test("the taste rail takes the lowest price cap and hides dishes above it", () => {
  assert.equal(planTasteRail({ ...base, filters: ["Under S$6"] }).maxPrice, 6);
  assert.equal(planTasteRail({ ...base, filters: ["Under S$6"], parsedMaxPrice: 5 }).maxPrice, 5);
  assert.equal(planTasteRail({ ...base, parsedMaxPrice: 9 }).maxPrice, 9);
  assert.equal(planTasteRail(base).maxPrice, undefined);

  const dishes = [{ price: 4 }, { price: 6 }, { price: 7.5 }, { price: 0 }, {}];
  assert.deepEqual(withinPriceCap(dishes, 6), [{ price: 4 }, { price: 6 }]);
  assert.equal(withinPriceCap(dishes).length, 5);
});

test("the taste rail hides under filters it cannot apply", () => {
  assert.equal(planTasteRail(base).show, true);
  assert.equal(planTasteRail({ ...base, filters: ["Halal"] }).show, false);
  assert.equal(planTasteRail({ ...base, parsedDietary: ["halal"] }).show, false);
  assert.equal(planTasteRail({ ...base, openNow: true }).show, false);
  assert.equal(planTasteRail({ ...base, inPlace: true }).show, false);
  assert.equal(planTasteRail({ ...base, mode: "stalls" }).show, false);
  assert.equal(planTasteRail({ ...base, foodTypes: ["Laksa"] }).show, false);
  for (const chip of ["Noodles", "Rice", "Japanese", "Western"] as const) {
    assert.equal(planTasteRail({ ...base, filters: [chip] }).show, false, chip);
  }
  // Dietary and price chips are honoured, so the rail stays.
  assert.equal(
    planTasteRail({ ...base, filters: ["Vegetarian", "Vegan", "Under S$6"] }).show,
    true,
  );
});

test("the applied-filters count covers chips, food types, Open now and typed filters", () => {
  assert.equal(
    appliedFilterCount({ filters: [], foodTypes: [], openNow: false, parsedPartCount: 0 }),
    0,
  );
  assert.equal(
    appliedFilterCount({
      filters: ["Halal", "Under S$6"],
      foodTypes: ["Laksa"],
      openNow: true,
      parsedPartCount: 2,
    }),
    6,
  );
  assert.equal(appliedFilterSummary(1), "1 filter on");
  assert.equal(appliedFilterSummary(3), "3 filters on");
});

test("one food group is open at a time in the Filters sheet", () => {
  assert.equal(expandedFoodGroup([], null), null);
  // By default the most recently shown group is open.
  assert.equal(expandedFoodGroup(["Rice", "Drinks"], null), "Drinks");
  // The group the diner opened wins while it is shown.
  assert.equal(expandedFoodGroup(["Rice", "Drinks"], "Rice"), "Rice");
  // A group no longer shown falls back to the latest one.
  assert.equal(expandedFoodGroup(["Drinks"], "Rice"), "Drinks");
  // Closing the open group leaves them all closed.
  assert.equal(expandedFoodGroup(["Rice", "Drinks"], NO_OPEN_FOOD_GROUP), null);
});
