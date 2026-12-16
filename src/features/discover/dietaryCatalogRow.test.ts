import assert from "node:assert/strict";
import test from "node:test";

import {
  dedupeStallDishes,
  dietaryRowSeeAllFilter,
  dietaryRowTitle,
  placeDishesFirst,
  planDietaryCatalogRow,
} from "./dietaryCatalogRow";

test("the Vegetarian chip reads vegetarian dishes from the catalogue", () => {
  assert.deepEqual(planDietaryCatalogRow(["vegetarian"], []), {
    serverFlags: ["vegetarian"],
    needs: ["vegetarian"],
    clientNeeds: [],
    cheap: false,
  });
});

test("saved halal, vegetarian or vegan needs read; other saved needs make no extra read", () => {
  assert.deepEqual(planDietaryCatalogRow(["dietary"], ["halal"])?.serverFlags, ["halal"]);
  assert.equal(planDietaryCatalogRow(["dietary"], ["pork_free", "nut_free", "keto"]), null);
  assert.equal(planDietaryCatalogRow(["dietary"], []), null);
  // Only the tags the catalogue indexes are sent; the rest are checked on each dish.
  const mixed = planDietaryCatalogRow(["dietary"], ["halal", "nut_free"]);
  assert.deepEqual(mixed?.serverFlags, ["halal"]);
  assert.deepEqual(mixed?.clientNeeds, ["nut_free"]);
  // Vegan is the stricter tag, so vegetarian is not asked for beside it.
  assert.deepEqual(planDietaryCatalogRow(["vegetarian", "dietary"], ["vegan"])?.serverFlags, [
    "vegan",
  ]);
});

test("the row sits only beside Dietary needs, Vegetarian and Under S$5", () => {
  assert.equal(planDietaryCatalogRow(["vegetarian", "spicy"], []), null);
  assert.equal(planDietaryCatalogRow(["dietary", "noodles"], ["halal"]), null);
  assert.equal(planDietaryCatalogRow([], ["halal"]), null);
  assert.equal(planDietaryCatalogRow(["vegetarian", "cheap"], [])?.cheap, true);
  // The saved needs count only while the Dietary needs chip is on.
  assert.deepEqual(planDietaryCatalogRow(["vegetarian"], ["halal"])?.needs, ["vegetarian"]);
});

test("See all carries the dietary chips, and hides when the dish list cannot match the row", () => {
  const veg = planDietaryCatalogRow(["vegetarian"], [])!;
  assert.equal(dietaryRowSeeAllFilter(veg), "Vegetarian");
  const halalVeg = planDietaryCatalogRow(["vegetarian", "dietary"], ["halal"])!;
  assert.equal(dietaryRowSeeAllFilter(halalVeg), "Vegetarian,Halal");
  // The dish list has no nut-free chip, and its price chip is S$6, not S$5.
  assert.equal(
    dietaryRowSeeAllFilter(planDietaryCatalogRow(["dietary"], ["halal", "nut_free"])!),
    null,
  );
  assert.equal(dietaryRowSeeAllFilter(planDietaryCatalogRow(["vegetarian", "cheap"], [])!), null);
});

test("one need makes a short title; several move under it, so the title never reads like a count", () => {
  assert.deepEqual(dietaryRowTitle(planDietaryCatalogRow(["vegetarian"], [])!), {
    title: "Vegetarian dishes near you",
    subtitle: undefined,
  });
  assert.deepEqual(
    dietaryRowTitle(planDietaryCatalogRow(["dietary"], ["halal", "vegan", "keto"])!),
    {
      title: "Dishes for your needs",
      subtitle: "Halal · Vegan +1",
    },
  );
  assert.equal(
    dietaryRowTitle(planDietaryCatalogRow(["vegetarian", "cheap"], [])!).subtitle,
    "Under S$5",
  );
});

test("a dish listed twice at one stall shows once, as the copy not in capitals", () => {
  const bites = [
    { dishId: "1", venueId: "v1", dishName: "VEGGIE DELITE" },
    { dishId: "2", venueId: "v2", dishName: "Veggie Delite" },
    { dishId: "3", venueId: "v1", dishName: "Veggie Delite™" },
    { dishId: "4", venueId: "v1", dishName: "Veggie   delite" },
  ];
  assert.deepEqual(
    dedupeStallDishes(bites).map((bite) => bite.dishId),
    ["3", "2"],
  );
  // The first copy keeps its place when both have lower case.
  assert.deepEqual(
    dedupeStallDishes([bites[2], bites[3]]).map((bite) => bite.dishId),
    ["3"],
  );
});

test("in a mall the place's own dishes lead, the rest keep their order", () => {
  const bites = [
    { id: "a", buildingId: "b2" },
    { id: "b", buildingId: "b1" },
    { id: "c", buildingId: "b2" },
  ];
  assert.deepEqual(
    placeDishesFirst(bites, "b2").map((bite) => bite.id),
    ["a", "c", "b"],
  );
  assert.deepEqual(
    placeDishesFirst(bites, undefined).map((bite) => bite.id),
    ["a", "b", "c"],
  );
});
