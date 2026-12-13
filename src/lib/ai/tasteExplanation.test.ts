import assert from "node:assert/strict";
import test from "node:test";

import { explainDishForPalate } from "./tasteExplanation";

const SPICY_USER = {
  hasSkippedTasteQuiz: false,
  tasteVector: { sweet: 3, spicy: 9, sour: 4, salty: 6, rich: 8, aromatic: 7 },
};

const MILD_USER = {
  hasSkippedTasteQuiz: false,
  tasteVector: { sweet: 4, spicy: 2, sour: 3, salty: 6, rich: 4, aromatic: 5 },
};

const LAKSA = {
  tasteVector: { sweet: 3, spicy: 8.5, sour: 2, salty: 6, rich: 8.5, aromatic: 8 },
  tasteConfidence: 0.9,
  rating: 4.7,
  reviewCount: 42,
};

test("explainDishForPalate returns short plain-English headline, <=2 chips, and verified % match", () => {
  const result = explainDishForPalate(LAKSA, SPICY_USER);
  assert.equal(result.headline, "Rich & spicy — your fav");
  assert.ok(result.headline.split(/\s+/).length <= 6);
  assert.ok(result.chips.length >= 1 && result.chips.length <= 2);
  assert.ok(result.matchPercent !== null && result.matchPercent >= 80);
});

test("explainDishForPalate hides % match when tasteConfidence is unverified or unknown", () => {
  const estimated = explainDishForPalate({ ...LAKSA, tasteConfidence: 0.4 }, SPICY_USER);
  assert.equal(estimated.matchPercent, null);
  assert.ok(estimated.chips.length >= 1);

  const unknown = explainDishForPalate({ ...LAKSA, tasteConfidence: 0 }, SPICY_USER);
  assert.equal(unknown.matchPercent, null);
  assert.deepEqual(unknown.chips, []);
});

test("explainDishForPalate explains mild preference clearly", () => {
  const porridge = {
    tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 5, rich: 3, aromatic: 4 },
    tasteConfidence: 0.85,
  };
  const result = explainDishForPalate(porridge, MILD_USER);
  assert.equal(result.headline, "Mild, easy on the spice");
  assert.deepEqual(result.chips, ["Mild spice"]);
});
