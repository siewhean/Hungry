import assert from "node:assert/strict";
import test from "node:test";

import {
  applyPreferenceFeedback,
  canonicalDishKey,
  canonicalVenueBrand,
  clearDislikedDish,
  createInitialPreferenceStateV3,
  getDishFamilyLabel,
  getDishFeedbackStatus,
  getSelectableAxisDislikeOptions,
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
  type PreferenceDishInput,
} from "./preferenceEngineV3";

function makeDish(
  overrides: Partial<PreferenceDishInput> & { id: string; name: string },
): PreferenceDishInput {
  return {
    price: 6.5,
    priceRange: "$$",
    distanceMeters: 400,
    rating: 4.5,
    reviewCount: 20,
    tasteTags: [],
    cuisineTags: [],
    tasteVector: { sweet: 4, spicy: 5, sour: 3, salty: 6, rich: 6, aromatic: 6 },
    tasteConfidence: 0.9,
    ...overrides,
  };
}

test("ingredient-scoped dislike suppresses organ & mala dishes without hurting Laksa or Ramen", () => {
  let state = createInitialPreferenceStateV3();
  const laksa = makeDish({
    id: "d-laksa",
    name: "Katong Laksa",
    cuisineTags: ["Singaporean"],
    tasteVector: { sweet: 5, spicy: 6, sour: 2, salty: 7, rich: 8, aromatic: 8 },
  });
  const ramen = makeDish({
    id: "d-ramen",
    name: "Tonkotsu Ramen",
    cuisineTags: ["Japanese"],
    tasteVector: { sweet: 3, spicy: 2, sour: 1, salty: 8, rich: 9, aromatic: 6 },
  });
  const malaOffal = makeDish({
    id: "d-mala-offal",
    name: "Mala Pork Organ Soup",
    tasteVector: { sweet: 2, spicy: 8, sour: 2, salty: 8, rich: 7, aromatic: 7 },
  });
  const kwayChap = makeDish({
    id: "d-kway-chap",
    name: "Kway Chap (Pork Intestine & Liver)",
    tasteVector: { sweet: 3, spicy: 1, sour: 1, salty: 7, rich: 6, aromatic: 7 },
  });

  state = applyPreferenceFeedback(state, laksa, { action: "love" });
  state = applyPreferenceFeedback(state, ramen, { action: "like" });
  state = applyPreferenceFeedback(state, malaOffal, {
    action: "dislike",
    reason: "ingredient",
    avoidTokens: ["organ", "mala"],
  });

  const kwayChapScore = scoreDishV3(state, kwayChap);
  const laksaScore = scoreDishV3(state, laksa);
  const ramenScore = scoreDishV3(state, ramen);

  assert.equal(kwayChapScore.verdict, "Avoided");
  assert.ok(kwayChapScore.penaltyReasons.some((r) => r.includes("organ")));
  assert.ok(laksaScore.verdict === "Great match" || laksaScore.verdict === "Good match");
  assert.ok(ramenScore.matchPercent > kwayChapScore.matchPercent + 30);
});

test("too_spicy penalty demotes extra-spicy dishes while keeping mild spicy dishes strong", () => {
  let state = createInitialPreferenceStateV3();
  const mildCurry = makeDish({
    id: "d-mild",
    name: "Mild Japanese Chicken Curry",
    tasteVector: { sweet: 5, spicy: 4, sour: 2, salty: 6, rich: 7, aromatic: 7 },
  });
  const fireMala = makeDish({
    id: "d-fire",
    name: "Extra Spicy Mala Dry Pot",
    tasteVector: { sweet: 2, spicy: 9.5, sour: 2, salty: 8, rich: 7, aromatic: 8 },
  });

  state = applyPreferenceFeedback(state, mildCurry, { action: "love" });
  state = applyPreferenceFeedback(state, fireMala, {
    action: "dislike",
    reason: "too_spicy",
  });

  const mildRes = scoreDishV3(state, mildCurry);
  const fireRes = scoreDishV3(state, fireMala);
  assert.ok(mildRes.matchPercent > 65);
  assert.ok(fireRes.penaltyReasons.some((r) => r.toLowerCase().includes("spicy")));
  assert.ok(mildRes.finalScore > fireRes.finalScore + 25);
});

test("preference beats pure distance: loved dish 1.8km away outranks close disliked/mediocre dish", () => {
  let state = createInitialPreferenceStateV3();
  state = seedPreferencesFromInput(state, {
    likes: ["Crispy Chicken Cutlet", "Western Grill"],
    dislikes: ["Porridge"],
    avoidIngredients: ["bittergourd"],
  });

  const farCutlet = makeDish({
    id: "d-far",
    name: "Crispy Chicken Cutlet with Fries",
    venueId: "v-far",
    distanceMeters: 1850,
    tasteVector: { sweet: 3, spicy: 2, sour: 2, salty: 7, rich: 7, aromatic: 6 },
  });
  const nearPorridge = makeDish({
    id: "d-near-porridge",
    name: "Century Egg Pork Porridge",
    venueId: "v-near-1",
    distanceMeters: 60,
    tasteVector: { sweet: 2, spicy: 0, sour: 1, salty: 6, rich: 5, aromatic: 5 },
  });
  const nearBittergourd = makeDish({
    id: "d-near-bg",
    name: "Bittergourd Fish Soup",
    venueId: "v-near-2",
    distanceMeters: 90,
    tasteVector: { sweet: 2, spicy: 1, sour: 2, salty: 6, rich: 4, aromatic: 6 },
  });

  const ranked = rankDishesV3(state, [nearPorridge, nearBittergourd, farCutlet]);
  assert.equal(ranked[0]?.dish.id, "d-far");
  assert.equal(ranked[0]?.result.verdict, "Great match");
  assert.equal(ranked.at(-1)?.result.verdict, "Avoided");
});

test("dish_style dislike suppresses matching style without harming unrelated spice/flavor axes", () => {
  let state = createInitialPreferenceStateV3();
  const laksa = makeDish({
    id: "d-laksa",
    name: "Curry Laksa",
    tasteVector: { sweet: 4, spicy: 7, sour: 2, salty: 7, rich: 8, aromatic: 8 },
  });
  const salad = makeDish({
    id: "d-salad",
    name: "Grilled Chicken Caesar Salad",
    foodTypeTag: "salad",
    tasteVector: { sweet: 3, spicy: 1, sour: 5, salty: 5, rich: 4, aromatic: 4 },
  });

  state = applyPreferenceFeedback(state, laksa, { action: "love" });
  state = applyPreferenceFeedback(state, salad, { action: "dislike", reason: "dish_style" });

  const anotherSalad = makeDish({
    id: "d-salad-2",
    name: "Smoked Salmon Salad",
    foodTypeTag: "salad",
  });
  assert.equal(scoreDishV3(state, anotherSalad).verdict, "Avoided");
  assert.ok(scoreDishV3(state, laksa).matchPercent >= 65);
});

test("standalone vegetable side dishes rank below main meals and rendang avoid blocks rendang bento", () => {
  let state = createInitialPreferenceStateV3();
  state = seedPreferencesFromInput(state, {
    likes: ["Curry Chicken Rice", "Laksa"],
    avoidIngredients: ["beef", "rendang"],
    spiceLevel: "high",
  });

  const morningGlory = makeDish({
    id: "d-veg",
    name: "Stir-fried Morning Glory with Sambal",
    venueId: "v-1",
    buildingName: "Jurong Point",
    tasteVector: { sweet: 2, spicy: 7, sour: 1, salty: 7, rich: 5, aromatic: 8 },
  });
  const mushroomRendang = makeDish({
    id: "d-rendang",
    name: "Signature Lion Mane Mushroom Rendang Bento",
    venueId: "v-2",
    buildingName: "Jurong Point",
  });
  const curryChicken = makeDish({
    id: "d-curry",
    name: "Curry Chicken with Rice",
    venueId: "v-3",
    buildingName: "Blk 651",
    distanceMeters: 900,
    tasteVector: { sweet: 3, spicy: 7, sour: 1, salty: 7, rich: 8, aromatic: 8 },
  });

  const ranked = rankDishesV3(state, [morningGlory, mushroomRendang, curryChicken], {
    maxPerBuilding: 1,
  });
  assert.equal(ranked[0]?.dish.id, "d-curry");
  assert.equal(scoreDishV3(state, mushroomRendang).verdict, "Avoided");
  assert.ok(
    scoreDishV3(state, curryChicken).finalScore > scoreDishV3(state, morningGlory).finalScore + 15,
  );
});

test("deduplicates same dish across outlets, collapses brand variations, flags Spring Chicken side, and balances spice", () => {
  assert.equal(canonicalVenueBrand("Pizza Hut (Boon Lay Community Centre)"), "pizza hut");
  assert.equal(canonicalVenueBrand("Pizza Hut (Nanyang Community Club)"), "pizza hut");
  assert.equal(canonicalDishKey("McSpicy® with Cheese"), "mcspicy");
  assert.equal(canonicalDishKey("Double McSpicy"), "mcspicy");
  assert.equal(isStandaloneSideDish({ name: "Spring Chicken" }), true);
  assert.equal(isStandaloneSideDish({ name: "Half Spring Chicken Set" }), false);

  let state = createInitialPreferenceStateV3();
  state = seedPreferencesFromInput(state, {
    likes: ["Curry Chicken Rice", "Laksa"],
    spiceLevel: "high",
  });

  const pizza1 = makeDish({
    id: "p1",
    name: "Curry Zazzle Baked Rice",
    venueId: "v1",
    venueName: "Pizza Hut (Boon Lay CC)",
    tasteVector: { sweet: 3, spicy: 7.5, sour: 2, salty: 7, rich: 8, aromatic: 8 },
  });
  const pizza2 = makeDish({
    id: "p2",
    name: "Curry Zazzle Baked Rice",
    venueId: "v2",
    venueName: "Pizza Hut (Nanyang CC)",
    tasteVector: { sweet: 3, spicy: 7.5, sour: 2, salty: 7, rich: 8, aromatic: 8 },
  });
  const mc1 = makeDish({
    id: "m1",
    name: "McSpicy® with Cheese",
    venueId: "v3",
    venueName: "McDonald's (Pioneer Mall)",
    tasteVector: { sweet: 2, spicy: 8, sour: 1, salty: 7, rich: 8, aromatic: 6 },
  });
  const mc2 = makeDish({
    id: "m2",
    name: "Double McSpicy",
    venueId: "v4",
    venueName: "McDonald's (291 Boon Lay Way)",
    tasteVector: { sweet: 2, spicy: 8, sour: 1, salty: 7, rich: 8, aromatic: 6 },
  });
  const nonSpicyRich = makeDish({
    id: "r1",
    name: "Tonkotsu Ramen",
    venueId: "v5",
    venueName: "Ichiban",
    tasteVector: { sweet: 3, spicy: 1, sour: 1, salty: 8, rich: 9, aromatic: 7 },
  });
  const nonSpicySavory = makeDish({
    id: "r2",
    name: "Bak Kut Teh Soup Set",
    venueId: "v6",
    venueName: "Tradition Soup",
    tasteVector: { sweet: 2, spicy: 2, sour: 1, salty: 7, rich: 7, aromatic: 9 },
  });

  const ranked = rankDishesV3(state, [pizza1, pizza2, mc1, mc2, nonSpicyRich, nonSpicySavory], {
    limit: 4,
    maxPerBrand: 1,
    maxPerCanonicalDish: 1,
    maxHighSpicyRatio: 0.5,
  });

  assert.equal(ranked.length, 4);
  const ids = ranked.map((x) => x.dish.id);
  assert.ok(!(ids.includes("p1") && ids.includes("p2")), "duplicate Pizza Hut dish removed");
  assert.ok(
    !(ids.includes("m1") && ids.includes("m2")),
    "duplicate McDonald's McSpicy variation removed",
  );
  const highSpicyCount = ranked.filter((x) => (x.dish.tasteVector?.spicy ?? 0) >= 7).length;
  assert.ok(highSpicyCount <= 2, "high spicy dishes capped at 50% so rich/aromatic mains appear");
});

test("management helpers support status, selectable tokens, and undo/removal", () => {
  let state = createInitialPreferenceStateV3();
  assert.equal(hasActivePreferenceSignals(state), false);

  const beefBurger = makeDish({ id: "b1", name: "Double Beef Cheese Burger" });
  const tokens = getSelectableDishAvoidTokens(beefBurger);
  assert.ok(tokens.some((t) => t.key === "beef"));

  state = applyPreferenceFeedback(state, beefBurger, {
    action: "dislike",
    reason: "ingredient",
    avoidTokens: ["beef"],
  });
  assert.equal(hasActivePreferenceSignals(state), true);
  assert.equal(getDishFeedbackStatus(state, "b1"), "dislike");
  assert.equal(scoreDishV3(state, beefBurger).verdict, "Avoided");

  state = removeAvoidedToken(state, "beef");
  state = clearDislikedDish(state, "b1");
  assert.equal(getDishFeedbackStatus(state, "b1"), null);
  assert.notEqual(scoreDishV3(state, beefBurger).verdict, "Avoided");
});

test("general dislike hides the dish, same dish at another outlet, and similar dishes in the same family", () => {
  let state = createInitialPreferenceStateV3();
  const laksa1 = makeDish({ id: "l1", name: "Katong Laksa", venueId: "v1" });
  const laksaSameNameOtherStall = makeDish({ id: "l2", name: "Katong Laksa", venueId: "v2" });
  const laksaSimilarFamily = makeDish({ id: "l3", name: "Sungei Road Laksa", venueId: "v3" });
  const chickenRice = makeDish({ id: "cr1", name: "Hainanese Chicken Rice", venueId: "v4" });

  state = applyPreferenceFeedback(state, laksa1, { action: "dislike", reason: "general" });

  assert.equal(isDishSuppressedByPreferenceV3(state, laksa1), true);
  assert.equal(isDishSuppressedByPreferenceV3(state, laksaSameNameOtherStall), true);
  assert.equal(isDishSuppressedByPreferenceV3(state, laksaSimilarFamily), true);
  assert.equal(isDishSuppressedByPreferenceV3(state, chickenRice), false);

  state = clearDislikedDish(state, "l1");
  state = removePenalizedFamily(state, "laksa");
  assert.equal(isDishSuppressedByPreferenceV3(state, laksa1), false);
  assert.equal(isDishSuppressedByPreferenceV3(state, laksaSimilarFamily), false);
});

test("ingredient-avoided and too_spicy dishes are suppressed from recommendations", () => {
  let state = createInitialPreferenceStateV3();
  const mala = makeDish({
    id: "m1",
    name: "Mala Beef Pot",
    tasteVector: { sweet: 2, spicy: 9, sour: 2, salty: 8, rich: 7, aromatic: 8 },
  });
  const otherSpicy = makeDish({
    id: "s1",
    name: "Super Spicy Tom Yum",
    tasteVector: { sweet: 3, spicy: 8.5, sour: 7, salty: 7, rich: 5, aromatic: 7 },
  });
  const mildChicken = makeDish({
    id: "c1",
    name: "Steamed Chicken Rice",
    tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 6 },
  });

  state = applyPreferenceFeedback(state, mala, { action: "dislike", reason: "too_spicy" });
  assert.equal(isDishSuppressedByPreferenceV3(state, otherSpicy), true);
  assert.equal(isDishSuppressedByPreferenceV3(state, mildChicken), false);
});

test("Coke Zero offers Not sweet enough + Zero sugar, never Too spicy or Too sweet, and scopes penalty to drinks/desserts", () => {
  const cokeZero = makeDish({
    id: "drink-coke-zero",
    name: "Coke Zero",
    foodTypeTag: "soft drinks",
    course: "drink",
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 0, rich: 0, aromatic: 2 },
  });
  const pepsiBlack = makeDish({
    id: "drink-pepsi-black",
    name: "Pepsi Black",
    foodTypeTag: "soft drinks",
    course: "drink",
    tasteVector: { sweet: 2, spicy: 0, sour: 1, salty: 0, rich: 0, aromatic: 2 },
  });
  const kopiKosong = makeDish({
    id: "drink-kopi-kosong",
    name: "Kopi O Kosong",
    foodTypeTag: "kopi & teh",
    course: "drink",
    tasteVector: { sweet: 0.5, spicy: 0, sour: 1, salty: 0, rich: 2, aromatic: 7 },
  });
  const milkTea = makeDish({
    id: "drink-milk-tea",
    name: "Brown Sugar Milk Tea",
    foodTypeTag: "bubble tea",
    course: "drink",
    tasteVector: { sweet: 8.5, spicy: 0, sour: 0, salty: 0, rich: 7, aromatic: 5 },
  });
  const chickenRice = makeDish({
    id: "food-cr",
    name: "Hainanese Chicken Rice",
    tasteVector: { sweet: 1.5, spicy: 1, sour: 0.5, salty: 6, rich: 5, aromatic: 7 },
  });
  const fishSoup = makeDish({
    id: "food-fs",
    name: "Sliced Fish Soup",
    tasteVector: { sweet: 1, spicy: 0, sour: 0.5, salty: 5, rich: 3, aromatic: 6 },
  });

  const axisOptions = getSelectableAxisDislikeOptions(cokeZero);
  assert.ok(
    axisOptions.some((o) => o.key === "not_sweet_enough" && o.label === "Not sweet enough"),
  );
  assert.ok(!axisOptions.some((o) => o.key === "too_spicy"));
  assert.ok(!axisOptions.some((o) => o.key === "too_sweet"));

  const tokens = getSelectableDishAvoidTokens(cokeZero);
  assert.ok(tokens.some((t) => t.key === "zero_sugar"));
  assert.ok(tokens.some((t) => t.key === "carbonated"));

  let state = createInitialPreferenceStateV3();
  state = applyPreferenceFeedback(state, cokeZero, {
    action: "dislike",
    reason: "not_sweet_enough",
  });

  assert.equal(isDishSuppressedByPreferenceV3(state, pepsiBlack), true);
  assert.equal(isDishSuppressedByPreferenceV3(state, kopiKosong), true);
  assert.equal(isDishSuppressedByPreferenceV3(state, milkTea), false);
  // Course-scoped: savoury mains with low sweet scores are never penalised!
  assert.equal(isDishSuppressedByPreferenceV3(state, chickenRice), false);
  assert.equal(isDishSuppressedByPreferenceV3(state, fishSoup), false);
  assert.equal(scoreDishV3(state, chickenRice).penaltyReasons.length, 0);
  assert.equal(scoreDishV3(state, fishSoup).penaltyReasons.length, 0);

  state = removeAxisPenalty(state, "not_sweet_enough");
  assert.equal(isDishSuppressedByPreferenceV3(state, pepsiBlack), false);
});

test("Seafood Marinara isolates Tomato sauce from Pasta so Aglio Olio, Carbonara, and Pesto are unpenalised", () => {
  const marinara = makeDish({
    id: "p-marinara",
    name: "Seafood Marinara Pasta",
    tasteVector: { sweet: 4, spicy: 2, sour: 5, salty: 6, rich: 5, aromatic: 6 },
  });
  const bolognese = makeDish({
    id: "p-bolognese",
    name: "Chicken Bolognese",
    tasteVector: { sweet: 4, spicy: 1, sour: 5, salty: 6, rich: 6, aromatic: 6 },
  });
  const aglioOlio = makeDish({
    id: "p-aglio",
    name: "Seafood Aglio Olio",
    tasteVector: { sweet: 1, spicy: 5, sour: 1, salty: 6, rich: 4, aromatic: 8 },
  });
  const carbonara = makeDish({
    id: "p-carbonara",
    name: "Chicken Carbonara",
    tasteVector: { sweet: 2, spicy: 0, sour: 0, salty: 7, rich: 8, aromatic: 5 },
  });
  const pesto = makeDish({
    id: "p-pesto",
    name: "Basil Pesto Pasta",
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 6, rich: 6, aromatic: 9 },
  });

  const tokens = getSelectableDishAvoidTokens(marinara);
  assert.ok(tokens.some((t) => t.key === "tomato_sauce" && t.label === "Tomato sauce"));
  assert.ok(tokens.some((t) => t.key === "seafood" && t.label === "Seafood"));
  assert.ok(!tokens.some((t) => t.key === "noodles" || t.key === "western"));
  assert.equal(getDishFamilyLabel(marinara), "Pasta");

  let state = createInitialPreferenceStateV3();
  state = applyPreferenceFeedback(state, marinara, {
    action: "dislike",
    reason: "ingredient",
    avoidTokens: ["tomato_sauce"],
  });

  const marinaraScore = scoreDishV3(state, marinara);
  const bologneseScore = scoreDishV3(state, bolognese);
  assert.equal(marinaraScore.verdict, "Avoided");
  assert.equal(bologneseScore.verdict, "Avoided");
  assert.ok(bologneseScore.penaltyReasons.some((r) => r.toLowerCase().includes("tomato sauce")));

  for (const otherPasta of [aglioOlio, carbonara, pesto]) {
    const res = scoreDishV3(state, otherPasta);
    assert.notEqual(res.verdict, "Avoided", `${otherPasta.name} should not be avoided`);
    assert.equal(res.penaltyReasons.length, 0, `${otherPasta.name} should have no penalty reasons`);
    assert.equal(isDishSuppressedByPreferenceV3(state, otherPasta), false);
  }
});

test("structured ingredients array extracts sauces and herbs even when dish name is generic", () => {
  const dish = makeDish({
    id: "p-generic",
    name: "Chef Special Pasta",
    ingredients: ["tomato sauce", "coriander", "garlic"],
  });
  const tokens = getSelectableDishAvoidTokens(dish);
  assert.ok(tokens.some((t) => t.key === "tomato_sauce"));
  assert.ok(tokens.some((t) => t.key === "coriander"));
  assert.ok(!tokens.some((t) => t.key === "noodles" || t.key === "western"));
});

test("savoury bidirectional axis options offer Too bland / Not spicy enough for mild dishes and Too spicy for hot dishes", () => {
  const blandSoup = makeDish({
    id: "d-bland",
    name: "Clear Tofu Soup",
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 2, rich: 2, aromatic: 2 },
  });
  const hotMala = makeDish({
    id: "d-mala",
    name: "Fiery Mala Xiang Guo",
    tasteVector: { sweet: 1, spicy: 9, sour: 1, salty: 8, rich: 7, aromatic: 8 },
  });

  const blandOpts = getSelectableAxisDislikeOptions(blandSoup);
  assert.ok(blandOpts.some((o) => o.key === "too_bland"));
  assert.ok(blandOpts.some((o) => o.key === "not_spicy_enough"));
  assert.ok(blandOpts.some((o) => o.key === "not_rich_enough"));
  assert.ok(!blandOpts.some((o) => o.key === "too_spicy"));

  const malaOpts = getSelectableAxisDislikeOptions(hotMala);
  assert.ok(malaOpts.some((o) => o.key === "too_spicy"));
  assert.ok(!malaOpts.some((o) => o.key === "not_spicy_enough"));
});

test("CodeRabbit regressions: Coke Zero without course, repeated soft too_bland, pesto burger family, and course-scoped not_sweet_enough weights", () => {
  // 1. Exact DishDetailScreenV2 shape (no `course` property)
  const cokeZeroNoCourse = makeDish({
    id: "drink-coke-zero-screen",
    name: "Coke Zero",
    foodTypeTag: "soft drinks",
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 0, rich: 0, aromatic: 2 },
  });
  const screenAxisOpts = getSelectableAxisDislikeOptions(cokeZeroNoCourse);
  assert.ok(screenAxisOpts.some((o) => o.key === "not_sweet_enough"));
  assert.ok(!screenAxisOpts.some((o) => o.key === "too_spicy"));
  assert.ok(!screenAxisOpts.some((o) => o.key === "too_sweet"));

  // 2. Repeated soft too_bland feedback lowers score without hard-suppressing a third dish
  const bland1 = makeDish({
    id: "b1",
    name: "Plain Soup A",
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 2, rich: 2, aromatic: 2 },
  });
  const bland2 = makeDish({
    id: "b2",
    name: "Plain Soup B",
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 2, rich: 2, aromatic: 2 },
  });
  const bland3 = makeDish({
    id: "b3",
    name: "Plain Soup C",
    tasteVector: { sweet: 1, spicy: 1, sour: 1, salty: 3, rich: 3, aromatic: 3 },
  });
  let blandState = createInitialPreferenceStateV3();
  blandState = applyPreferenceFeedback(blandState, bland1, {
    action: "dislike",
    reason: "too_bland",
  });
  blandState = applyPreferenceFeedback(blandState, bland2, {
    action: "dislike",
    reason: "too_bland",
  });
  const bland3Score = scoreDishV3(blandState, bland3);
  assert.ok(bland3Score.penaltyReasons.length > 0);
  assert.notEqual(bland3Score.verdict, "Avoided");
  assert.equal(isDishSuppressedByPreferenceV3(blandState, bland3), false);

  // 3. Explicit non-pasta format wins over pasta sauce keywords
  const pestoBurger = makeDish({ id: "burger-pesto", name: "Grilled Pesto Burger" });
  const marinaraPizza = makeDish({ id: "pizza-marinara", name: "Marinara Pizza" });
  assert.equal(getDishFamilyLabel(pestoBurger), "Burgers");
  assert.notEqual(getDishFamilyLabel(marinaraPizza), "Pasta");

  // 4. Seeding not_sweet_enough does not lower a savoury dish's matchPercent via global axis weight
  const savouryZeroSweet = makeDish({
    id: "sav-zero",
    name: "Steamed Chicken Rice",
    tasteVector: { sweet: 0, spicy: 0, sour: 0, salty: 6, rich: 5, aromatic: 7 },
    tasteConfidence: 1.0,
  });
  const baseState = createInitialPreferenceStateV3();
  const seededState = seedPreferencesFromInput(baseState, {
    axisPenalties: ["not_sweet_enough"],
  });
  assert.equal(
    scoreDishV3(seededState, savouryZeroSweet).matchPercent,
    scoreDishV3(baseState, savouryZeroSweet).matchPercent,
  );
  const removedState = removeAxisPenalty(seededState, "not_sweet_enough");
  assert.equal(Object.keys(removedState.weights).length, 0);
});
