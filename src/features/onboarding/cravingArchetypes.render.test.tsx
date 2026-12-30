import assert from "node:assert/strict";
import test from "node:test";

import {
  CRAVING_ARCHETYPES,
  cravingArchetypesForDiet,
  cravingArchetypeToDishDetail,
} from "./cravingArchetypes";
import { NEUTRAL_TASTE_VECTOR, seedTasteVectorFromOnboarding } from "./tasteSeed";

test("CRAVING_ARCHETYPES provides 19 distinct Singapore food styles with local images", () => {
  assert.equal(CRAVING_ARCHETYPES.length, 19);
  const ids = new Set(CRAVING_ARCHETYPES.map((item) => item.id));
  assert.equal(ids.size, 19);
  for (const item of CRAVING_ARCHETYPES) {
    assert.ok(item.imageSource, `${item.id} has a bundled imageSource`);
    assert.ok(item.name.length > 0);
  }
});

test("cravingArchetypesForDiet strictly enforces single and combined dietary flags", () => {
  const halal = cravingArchetypesForDiet(["halal"]);
  assert.ok(halal.length >= 6);
  assert.ok(halal.every((item) => item.dietaryFlags.includes("halal")));

  const vegan = cravingArchetypesForDiet(["vegan"]);
  assert.ok(vegan.length >= 2);
  assert.ok(vegan.every((item) => item.dietaryFlags.includes("vegan")));

  const halalVegetarian = cravingArchetypesForDiet(["halal", "vegetarian"]);
  assert.ok(halalVegetarian.length >= 3);
  assert.ok(
    halalVegetarian.every(
      (item) => item.dietaryFlags.includes("halal") && item.dietaryFlags.includes("vegetarian"),
    ),
  );
});

test("cravingArchetypeToDishDetail feeds seedTasteVectorFromOnboarding accurately", () => {
  const dishes = CRAVING_ARCHETYPES.map(cravingArchetypeToDishDetail);
  const byId = new Map(dishes.map((dish) => [dish.id, dish]));
  const seeded = seedTasteVectorFromOnboarding({
    likedDishIds: ["craving-mala", "craving-laksa", "craving-korean-stew"],
    passedDishIds: [],
    dishesById: byId,
    baseVector: { ...NEUTRAL_TASTE_VECTOR },
  });
  assert.equal(seeded.hasEnoughSignals, true);
  assert.ok(
    seeded.tasteVector.spicy > NEUTRAL_TASTE_VECTOR.spicy,
    "liking spicy craving cards raises the spicy axis",
  );
});
