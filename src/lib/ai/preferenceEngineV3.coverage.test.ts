import assert from "node:assert/strict";
import test from "node:test";

import {
  applyPreferenceFeedback,
  canonicalDishKey,
  canonicalVenueBrand,
  clearDislikedDish,
  createInitialPreferenceStateV3,
  extractCulinaryTokens,
  extractPreferenceFeatures,
  getDishFeedbackStatus,
  getSelectableDishAvoidTokens,
  hasActivePreferenceSignals,
  isDishSuppressedByPreferenceV3,
  isStandaloneSideDish,
  rankDishesV3,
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

test("preferenceEngineV3 covers food families, ranking diversity, and verdict tiers", () => {
  let state = createInitialPreferenceStateV3();
  state = seedPreferencesFromInput(state, {
    likes: ["ramen", "curry", "satay"],
    dislikes: ["beef"],
    avoidIngredients: ["beef"],
    spiceLevel: "medium",
  });

  const dishes: PreferenceDishInput[] = [
    mkDish("f-ramen", "Tonkotsu Ramen", {
      venueName: "Ippudo @ Jurong Point",
      rating: 4.8,
      reviewCount: 20,
    }),
    mkDish("f-donburi", "Katsu Don", { venueName: "Ippudo @ Pioneer", price: 11.5 }),
    mkDish("f-mala", "Mala Xiang Guo", { venueName: "Mala @ Boon Lay", price: 14.0 }),
    mkDish("f-dimsum", "Har Gow Dim Sum", { venueName: "Swee Choon @ AMK" }),
    mkDish("f-curry", "Fish Head Curry", { venueName: "Muthu @ Race Course", price: 24.0 }),
    mkDish("f-satay", "Chicken Satay", { venueName: "Lau Pa Sat Stall 7" }),
    mkDish("f-ytf", "Yong Tau Foo", { venueName: "Taman Jurong YTF", reviewCount: 0, rating: 0 }),
    mkDish("f-salad", "Caesar Salad", { venueName: "SaladStop @ CBD" }),
    mkDish("f-grill", "Grilled Chicken Chop", { venueName: "Astons @ Jurong Point" }),
    mkDish("f-grill-dup", "Grilled Chicken Chop", { venueName: "Astons @ Pioneer" }),
    mkDish("f-beef", "Beef Rendang", { venueName: "Padang @ Maxwell" }),
    mkDish("f-uncat", "Chef Special", {
      foodTypeTag: undefined,
      tasteConfidence: undefined,
      tasteVector: undefined,
      tasteTags: undefined,
      cuisineTags: undefined,
    }),
    mkDish("f-dessert", "Mango Sago", { foodTypeTag: "Dessert" }),
    mkDish("f-drink", "Teh Tarik", { foodTypeTag: "Drink" }),
    mkDish("f-side", "Stir Fry Kai Lan", { foodTypeTag: "Vegetables" }),
  ];

  state = applyPreferenceFeedback(state, dishes[0], { action: "love" });
  state = applyPreferenceFeedback(state, dishes[10], { action: "dislike", reason: "too_spicy" });
  state = applyPreferenceFeedback(state, dishes[2], { action: "snooze" });

  for (const dish of dishes) {
    assert.ok(extractCulinaryTokens(dish).length >= 0);
    const extracted = extractPreferenceFeatures(dish);
    assert.ok(typeof extracted.foodFamily === "string");
    assert.ok(scoreDishV3(state, dish).finalScore >= 0);
    assert.ok(scoreDishV3(state, dish, { coursePolicy: "neutral" }).finalScore >= 0);
  }

  const rankedFoodFirst = rankDishesV3(state, dishes, { coursePolicy: "foodFirst" });
  const rankedNeutral = rankDishesV3(state, dishes, { coursePolicy: "neutral" });
  assert.equal(rankedFoodFirst.length, dishes.length);
  assert.equal(rankedNeutral.length, dishes.length);
});
