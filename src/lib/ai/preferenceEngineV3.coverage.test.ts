import assert from "node:assert/strict";
import test from "node:test";

import {
  applyPreferenceFeedback,
  canonicalDishKey,
  canonicalVenueBrand,
  clearDislikedDish,
  createInitialPreferenceStateV3,
  getDishFeedbackStatus,
  getSelectableDishAvoidTokens,
  hasActivePreferenceSignals,
  isDishSuppressedByPreferenceV3,
  isStandaloneSideDish,
  removeAvoidedToken,
  removeAxisPenalty,
  removePenalizedFamily,
  scoreDishV3,
  seedPreferencesFromInput,
  sigmoid,
  summarizePreferenceStateV3,
  type PreferenceDishInput,
} from "./preferenceEngineV3";

const mkDish = (
  id: string,
  name: string,
  overrides: Partial<PreferenceDishInput> = {},
): PreferenceDishInput => ({
  id,
  name,
  venueName: "Ah Hock @ Jurong Point",
  price: 6.5,
  priceRange: "$$",
  distanceMeters: 120,
  rating: 4.5,
  reviewCount: 25,
  tasteTags: ["spicy", "savory"],
  cuisineTags: ["chinese"],
  foodTypeTag: "Noodles",
  tasteVector: { sweet: 2, spicy: 8, sour: 1, salty: 6, rich: 7, aromatic: 8 },
  tasteConfidence: 0.9,
  ...overrides,
});

test("preferenceEngineV3 covers sigmoid, normalization helpers, and side-dish classification", () => {
  assert.equal(sigmoid(0), 0.5);
  assert.ok(sigmoid(10) > 0.99);
  assert.ok(sigmoid(-10) < 0.01);

  assert.equal(isStandaloneSideDish({ name: "Steamed Broccoli", course: "side" }), true);
  assert.equal(isStandaloneSideDish({ name: "Laksa", course: "main" }), false);
  assert.equal(canonicalVenueBrand(undefined), "");
  assert.equal(canonicalVenueBrand("Tori-Q (Jurong Point)"), "tori q");
  assert.equal(canonicalDishKey("Double McSpicy with Cheese (Large)"), "mcspicy");
});

test("preferenceEngineV3 covers seeding, feedback penalties, summaries, and removals", () => {
  let state = createInitialPreferenceStateV3();
  assert.equal(hasActivePreferenceSignals(state), false);

  state = seedPreferencesFromInput(state, {
    likes: ["laksa", ""],
    dislikes: ["beef rendang", "cilantro"],
    avoidIngredients: ["beef", ""],
    axisPenalties: ["too_spicy", "too_rich"],
    spiceLevel: "none",
  });
  assert.equal(hasActivePreferenceSignals(state), true);

  const laksa = mkDish("d-laksa", "Katong Laksa");
  const beef = mkDish("d-beef", "Beef Rendang", {
    tasteTags: ["beef", "rich"],
    foodTypeTag: "Rendang",
  });
  const mild = mkDish("d-mild", "Sliced Fish Soup", {
    tasteTags: ["light"],
    foodTypeTag: "Fish Soup",
    tasteVector: { sweet: 1, spicy: 1, sour: 1, salty: 4, rich: 2, aromatic: 5 },
  });

  state = applyPreferenceFeedback(state, laksa, { action: "love" });
  state = applyPreferenceFeedback(state, mild, { action: "like" });
  state = applyPreferenceFeedback(state, beef, { action: "dislike", reason: "too_rich" });
  state = applyPreferenceFeedback(state, mild, { action: "snooze" });

  assert.equal(getDishFeedbackStatus(state, "d-laksa"), "love");
  assert.equal(getDishFeedbackStatus(state, "d-beef"), "dislike");
  assert.equal(getDishFeedbackStatus(state, "d-mild"), "like");
  assert.equal(getDishFeedbackStatus(state, "d-missing"), null);

  const tokens = getSelectableDishAvoidTokens(beef);
  assert.ok(Array.isArray(tokens));

  const summary = summarizePreferenceStateV3(state);
  assert.ok(summary.dislikedDishEntries.some((d) => d.id === "d-beef"));
  assert.ok(summary.axisCeilingEntries.some((a) => a.key === "too_spicy"));

  const scoredPenalized = scoreDishV3(state, beef);
  assert.equal(scoredPenalized.verdict, "Avoided");
  assert.ok(scoredPenalized.penaltyReasons.length > 0);

  const laksaLoved = mkDish("d-laksa", "Katong Laksa", {
    tasteTags: ["rich", "spicy"],
    foodTypeTag: "Laksa",
  });
  state = applyPreferenceFeedback(state, laksaLoved, { action: "love" });
  state = applyPreferenceFeedback(state, laksaLoved, { action: "love" });
  assert.equal(getDishFeedbackStatus(state, "d-laksa"), "love");
  const scoredLoved = scoreDishV3(state, laksaLoved);
  assert.ok(scoredLoved.finalScore >= 0);

  const snoozedDish = mkDish("d-snooze", "Char Kway Teow");
  state = applyPreferenceFeedback(state, snoozedDish, { action: "snooze" });
  assert.ok(scoreDishV3(state, snoozedDish).penaltyReasons.includes("Snoozed for today"));

  const dessertDish = mkDish("d-dessert", "Mango Sago", { foodTypeTag: "Dessert" });
  const drinkDish = mkDish("d-drink", "Teh Tarik", { foodTypeTag: "Drink" });
  const sideDish = mkDish("d-side", "Stir Fry Kai Lan", { foodTypeTag: "Vegetables" });
  assert.ok(scoreDishV3(state, dessertDish).finalScore >= 0);
  assert.ok(scoreDishV3(state, drinkDish).finalScore >= 0);
  assert.ok(scoreDishV3(state, sideDish).finalScore >= 0);
  assert.ok(
    scoreDishV3(state, laksaLoved, { enableDistanceTieBreak: false, coursePolicy: "neutral" })
      .finalScore >= 0,
  );

  assert.equal(isDishSuppressedByPreferenceV3(state, beef), true);
  assert.equal(
    isDishSuppressedByPreferenceV3(
      state,
      mkDish("d-other", "Plain Porridge", {
        tasteTags: [],
        foodTypeTag: "Porridge",
        tasteVector: { sweet: 1, spicy: 1, sour: 1, salty: 3, rich: 2, aromatic: 3 },
      }),
    ),
    false,
  );

  state = removeAvoidedToken(state, "beef");
  state = removePenalizedFamily(state, "rendang");
  state = removeAxisPenalty(state, "too_spicy");
  state = clearDislikedDish(state, "d-beef");
  assert.equal(getDishFeedbackStatus(state, "d-beef"), null);
});
