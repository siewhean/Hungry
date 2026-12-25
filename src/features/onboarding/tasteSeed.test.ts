import assert from "node:assert/strict";
import test from "node:test";

import { NEUTRAL_TASTE_VECTOR, seedTasteVectorFromOnboarding } from "./tasteSeed";

const SPICY_LAKSA = {
  id: "dish-laksa",
  tasteVector: { sweet: 3, spicy: 9, sour: 2, salty: 6, rich: 8, aromatic: 8 },
  tasteConfidence: 0.9,
};

const MILD_PORRIDGE = {
  id: "dish-porridge",
  tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 5, rich: 3, aromatic: 3 },
  tasteConfidence: 0.9,
};

const CHAR_KWAY_TEOW = {
  id: "dish-ckt",
  tasteVector: { sweet: 6, spicy: 5, sour: 1, salty: 8, rich: 9, aromatic: 7 },
  tasteConfidence: 0.9,
};

test("seedTasteVectorFromOnboarding shifts vector toward liked dishes and away from passed dishes", () => {
  const dishesById = new Map([
    [SPICY_LAKSA.id, SPICY_LAKSA],
    [MILD_PORRIDGE.id, MILD_PORRIDGE],
    [CHAR_KWAY_TEOW.id, CHAR_KWAY_TEOW],
  ]);

  const result = seedTasteVectorFromOnboarding({
    likedDishIds: [SPICY_LAKSA.id, CHAR_KWAY_TEOW.id],
    passedDishIds: [MILD_PORRIDGE.id],
    dishesById,
    baseVector: NEUTRAL_TASTE_VECTOR,
  });

  assert.equal(result.signalCount, 3);
  assert.equal(result.hasEnoughSignals, true);
  assert.ok(result.tasteVector.spicy > NEUTRAL_TASTE_VECTOR.spicy);
  assert.ok(result.tasteVector.rich > NEUTRAL_TASTE_VECTOR.rich);
});

test("seedTasteVectorFromOnboarding marks hasEnoughSignals false below 3 signals", () => {
  const dishesById = new Map([[SPICY_LAKSA.id, SPICY_LAKSA]]);
  const result = seedTasteVectorFromOnboarding({
    likedDishIds: [SPICY_LAKSA.id],
    passedDishIds: [],
    dishesById,
  });

  assert.equal(result.signalCount, 1);
  assert.equal(result.hasEnoughSignals, false);
});
