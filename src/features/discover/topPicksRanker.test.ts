import assert from "node:assert/strict";
import test from "node:test";

import {
  resetTopPicksFeedback,
  recordDishDirectionsSignal,
  recordDishExplicitRejectSignal,
  recordDishMealConfirmedSignal,
  recordDishReviewSignal,
  recordDishSaveSignal,
  recordTopPickCardOpen,
  recordTopPicksExposure,
  recordTopPicksRefresh,
} from "@/features/discover/topPicksFeedback";
import { rankTopPicks, toPreferenceDishInput } from "@/features/discover/topPicksRanker";
import {
  applyPreferenceFeedback,
  createInitialPreferenceStateV3,
} from "@/lib/ai/preferenceEngineV3";
import type { Bite } from "@/lib/services/types";
import { useHomeVarietyStore } from "@/store/useHomeVarietyStore";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useProfileStore } from "@/store/useProfileStore";
import { useVisitCheckInStore } from "@/store/useVisitCheckInStore";
import type { DishDetail, TasteVector, UserProfile, VenueSummary } from "@/types/domain";

const GPS = { latitude: 1.3376, longitude: 103.6973 };
const NOW = Date.parse("2026-12-24T12:30:00+08:00");
const NEUTRAL: TasteVector = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };

function offsetLat(meters: number) {
  return GPS.latitude + meters / 111_195;
}

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: "user-test-1",
    displayName: "Tester",
    email: "tester@example.com",
    avatarUrl: "",
    profileVisibility: "public",
    dietaryPreferences: [],
    tasteVector: { ...NEUTRAL },
    favouriteDishIds: [],
    reviewedDishIds: [],
    stats: {
      dishesReviewed: 0,
      stallsVisited: 0,
      favouritesCount: 0,
      followersCount: 0,
      followingCount: 0,
    },
    ...overrides,
  };
}

function makeFixture(
  id: string,
  name: string,
  venueName: string,
  meters: number,
  overrides: {
    dish?: Partial<DishDetail>;
    venue?: Partial<VenueSummary>;
    bite?: Partial<Bite>;
  } = {},
) {
  const venueId = `v-${id}`;
  const dishId = `d-${id}`;
  const pin = { latitude: offsetLat(meters), longitude: GPS.longitude };
  const venue: VenueSummary = {
    id: venueId,
    buildingId: "b-1",
    name: venueName,
    unitNumber: "#01-01",
    floor: "L1",
    isOpen: true,
    topDishId: dishId,
    operatingHours: "08:00-23:00",
    deliveryLinks: [],
    latitude: pin.latitude,
    longitude: pin.longitude,
    coordinateSource: "venue",
    distanceMeters: meters,
    cuisineTags: ["Local"],
    ...overrides.venue,
  };
  const dish: DishDetail = {
    id: dishId,
    venueId,
    venueName,
    buildingId: "b-1",
    name,
    imageUrl: `https://cdn.example.com/${id}.jpg`,
    price: 6.5,
    priceRange: "$6.50",
    rating: 4.5,
    reviewCount: 25,
    distanceMeters: meters,
    liveCrowd: "low",
    tasteTags: ["Savory"],
    tasteVector: { ...NEUTRAL },
    tasteConfidence: 0.9,
    dietaryFlags: [],
    mustOrder: false,
    availabilityFlags: ["available"],
    gallery: [],
    reviews: [],
    unitNumber: "#01-01",
    floor: "L1",
    venuePin: pin,
    coordinateSource: "venue",
    mealSlots: ["breakfast", "lunch", "dinner", "supper"],
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealClassificationSource: "catalog_verified",
    mealClassificationConfidence: 0.95,
    ...overrides.dish,
  };
  const bite: Bite = {
    id: `bite-${id}`,
    authorId: "catalog",
    authorName: venueName,
    dishId,
    dishName: name,
    venueId,
    venueName,
    unitNumber: "#01-01",
    buildingId: "b-1",
    buildingName: "Pioneer",
    photoUrl: dish.imageUrl ?? "",
    caption: "",
    tasteStamp: { ...dish.tasteVector },
    cravingCount: 0,
    savedCount: 0,
    price: dish.price,
    rating: dish.rating,
    distanceMeters: meters,
    createdAt: "2026-12-24T04:00:00Z",
    expiresAt: "2026-12-25T04:00:00Z",
    ...overrides.bite,
  };
  return { venue, dish, bite };
}

test("rankTopPicks enforces sparse-supply safeguard and grounds cold-start explanations without fake palate claims", () => {
  const onlyOne = makeFixture("one", "Hainanese Chicken Rice", "Tian Tian", 200, {
    dish: {
      tasteVector: { sweet: 3, spicy: 1, sour: 1, salty: 7, rich: 6, aromatic: 8 },
      tasteConfidence: 0.9,
    },
  });
  const result = rankTopPicks({
    bites: [onlyOne.bite],
    dishes: new Map([[onlyOne.dish.id, onlyOne.dish]]),
    venues: [onlyOne.venue],
    hours: new Map([[onlyOne.venue.id, "open"]]),
    gps: GPS,
    slot: "lunch",
    now: NOW,
    profile: makeProfile({ tasteVector: { ...NEUTRAL } }),
    preferenceState: createInitialPreferenceStateV3(),
    previousShownIds: [],
    snoozed: {},
  });

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0]?.dish.id, "d-one");
  const reason = result.reasonsByDishId.get("d-one") ?? "";
  assert.match(reason, /4\.5 from 25 reviews/);
  assert.doesNotMatch(reason, /palate|fav|you love|you like/i);
});

test("rankTopPicks demotes recently eaten (<48h) and 3x skipped dishes while never allowing distance to beat strong preference", () => {
  const closePlain = makeFixture("close", "Chicken Porridge", "Porridge House", 90, {
    dish: {
      rating: 4.1,
      reviewCount: 10,
      tasteVector: { sweet: 2, spicy: 0, sour: 1, salty: 5, rich: 3, aromatic: 4 },
      tasteConfidence: 0.9,
    },
  });
  const farFav = makeFixture("far-fav", "Ayam Penyet", "Penyet King", 750, {
    dish: {
      rating: 4.6,
      reviewCount: 40,
      tasteVector: { sweet: 3, spicy: 9, sour: 2, salty: 7, rich: 7, aromatic: 8 },
      tasteConfidence: 0.9,
    },
  });
  const eatenYesterday = makeFixture("eaten", "Curry Chicken Rice", "Curry Corner", 150, {
    dish: {
      rating: 4.7,
      reviewCount: 50,
      tasteVector: { sweet: 3, spicy: 8, sour: 2, salty: 7, rich: 8, aromatic: 8 },
      tasteConfidence: 0.9,
    },
  });
  const skipped3x = makeFixture("skip", "Mala Xiang Guo", "Mala Lab", 180, {
    dish: {
      rating: 4.6,
      reviewCount: 30,
      tasteVector: { sweet: 2, spicy: 9, sour: 2, salty: 8, rich: 7, aromatic: 9 },
      tasteConfidence: 0.9,
    },
  });

  const spicyProfile = makeProfile({
    tasteVector: { sweet: 3, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 },
  });
  const fixtures = [closePlain, farFav, eatenYesterday, skipped3x];
  const result = rankTopPicks({
    bites: fixtures.map((f) => f.bite),
    dishes: new Map(fixtures.map((f) => [f.dish.id, f.dish])),
    venues: fixtures.map((f) => f.venue),
    hours: new Map(fixtures.map((f) => [f.venue.id, "open"])),
    gps: GPS,
    slot: "lunch",
    now: NOW,
    profile: spicyProfile,
    preferenceState: applyPreferenceFeedback(
      createInitialPreferenceStateV3(),
      toPreferenceDishInput(farFav.dish, farFav.venue),
      { action: "like", now: NOW - 10 * 24 * 60 * 60 * 1000 },
    ),
    recentlyEatenDishIds: { [eatenYesterday.dish.id]: NOW - 20 * 60 * 60 * 1000 },
    repeatedSkipCounts: { [skipped3x.dish.id]: 3 },
    previousShownIds: [],
    snoozed: {},
  });

  assert.equal(result.selected[0]?.dish.id, farFav.dish.id);
  const eatenItem = result.eligible.find((item) => item.dish.id === eatenYesterday.dish.id);
  const skippedItem = result.eligible.find((item) => item.dish.id === skipped3x.dish.id);
  assert.ok(eatenItem && eatenItem.breakdown.recencyPenalty >= 0.4);
  assert.ok(skippedItem && skippedItem.breakdown.noveltyAdjustment <= -0.15);
});

test("Stage 7 feedback differentiates open, save, directions, tried, review, refresh, and explicit reject", () => {
  resetTopPicksFeedback();
  useProfileStore.setState({
    profile: makeProfile({ id: "u-stage7" }),
  });
  usePreferenceV3Store.getState().resetPreferences();
  useHomeVarietyStore.setState({
    recentShownIds: [],
    avoidIds: [],
    recentlyEatenByDishId: {},
    repeatedSkipCounts: {},
  });
  useVisitCheckInStore.getState().reset();

  const f = makeFixture("fb", "Laksa", "Ah Huat Laksa", 300, {
    dish: {
      tasteVector: { sweet: 3, spicy: 8, sour: 3, salty: 7, rich: 8, aromatic: 9 },
      tasteConfidence: 0.9,
    },
  });

  // 1. Passive exposure records impression ONLY — never triggers repeated skip decay.
  const dishMap = new Map([[f.dish.id, f.dish]]);
  recordTopPicksExposure("s1", [f.bite], dishMap);
  recordTopPicksExposure("s2", [f.bite], dishMap);
  recordTopPicksExposure("s3", [f.bite], dishMap);
  assert.equal(useHomeVarietyStore.getState().repeatedSkipCounts[f.dish.id], undefined);

  // Explicit refresh past a viewed dish across 3 distinct slates triggers skip decay (saturated at 3).
  recordTopPicksRefresh("r1", [f.dish.id]);
  recordTopPicksRefresh("r2", [f.dish.id]);
  assert.equal(useHomeVarietyStore.getState().repeatedSkipCounts[f.dish.id], undefined);
  recordTopPicksRefresh("r3", [f.dish.id]);
  assert.equal(useHomeVarietyStore.getState().repeatedSkipCounts[f.dish.id], 3);
  recordTopPicksRefresh("r4", [f.dish.id]);
  assert.equal(useHomeVarietyStore.getState().repeatedSkipCounts[f.dish.id], 3);

  // 2. Card open is curiosity only: clears skip count, MUST NOT shift V3 weights.
  recordTopPickCardOpen("r3", f.bite, 0, f.dish);
  assert.equal(useHomeVarietyStore.getState().repeatedSkipCounts[f.dish.id], undefined);
  assert.equal(usePreferenceV3Store.getState().state.updateCount, 0);

  // 3. Refresh pushes dish down session shown list without adding a permanent dislike.
  recordTopPicksRefresh("r3", [f.dish.id]);
  assert.ok(useHomeVarietyStore.getState().recentShownIds.includes(f.dish.id));
  assert.equal(
    usePreferenceV3Store.getState().state.penalties.dislikedDishIds[f.dish.id],
    undefined,
  );

  // 4. Directions records intent/check-in ONLY, MUST NOT trigger recentlyEaten cooldown.
  recordDishDirectionsSignal(f.dish, f.venue);
  assert.equal(useVisitCheckInStore.getState().pendingVisit?.dishId, f.dish.id);
  assert.equal(useHomeVarietyStore.getState().recentlyEatenByDishId[f.dish.id], undefined);

  // 5. Save applies a mild positive update (does NOT add to likedDishIds yet).
  recordDishSaveSignal(f.dish, f.venue);
  assert.equal(usePreferenceV3Store.getState().state.updateCount, 1);
  assert.equal(usePreferenceV3Store.getState().state.likedDishIds.includes(f.dish.id), false);

  // 6. Meal confirmation records recentlyEaten timestamp AND positive V3 update.
  recordDishMealConfirmedSignal(f.dish, f.venue, NOW);
  assert.equal(useHomeVarietyStore.getState().recentlyEatenByDishId[f.dish.id], NOW);
  assert.equal(usePreferenceV3Store.getState().state.likedDishIds.includes(f.dish.id), true);

  // 7. Neutral 3-star review leaves V3 updateCount unchanged; 5-star promotes to loved.
  const countBefore3 = usePreferenceV3Store.getState().state.updateCount;
  recordDishReviewSignal(f.dish, 3, f.venue);
  assert.equal(usePreferenceV3Store.getState().state.updateCount, countBefore3);
  recordDishReviewSignal(f.dish, 5, f.venue);
  assert.equal(usePreferenceV3Store.getState().state.lovedDishIds.includes(f.dish.id), true);

  // 8. Explicit reject suppresses the dish and records scoped penalty.
  recordDishExplicitRejectSignal(f.dish, "ingredient", ["laksa_coconut"], f.venue);
  assert.ok(usePreferenceV3Store.getState().state.penalties.dislikedDishIds[f.dish.id]);
  assert.ok(usePreferenceV3Store.getState().state.penalties.avoidedTokens.laksa_coconut);
});

test("account reset clears previous openings and pending skip history", () => {
  resetTopPicksFeedback();
  useHomeVarietyStore.setState({ repeatedSkipCounts: {} });
  const a = makeFixture("skipA", "Laksa", "A", 300, {});
  const b = makeFixture("skipB", "Chicken Rice", "B", 300, {});
  const dishMap = new Map([
    [a.dish.id, a.dish],
    [b.dish.id, b.dish],
  ]);
  const picks = [a.bite, b.bite];
  recordTopPicksRefresh("first", [a.bite.dishId, b.bite.dishId]);
  recordTopPicksRefresh("second", [a.bite.dishId, b.bite.dishId]);
  recordTopPickCardOpen("second", a.bite, 0, a.dish);
  resetTopPicksFeedback();
  recordTopPicksRefresh("third", [a.bite.dishId, b.bite.dishId]);
  assert.deepEqual(useHomeVarietyStore.getState().repeatedSkipCounts, {});
  recordTopPicksRefresh("fourth", [a.bite.dishId, b.bite.dishId]);
  recordTopPicksRefresh("fifth", [a.bite.dishId, b.bite.dishId]);
  assert.deepEqual(useHomeVarietyStore.getState().repeatedSkipCounts, {
    [a.dish.id]: 3,
    [b.dish.id]: 3,
  });
});

test("Step 11: 8-reason dislike distinguishes temporary vs permanent, undoLastFeedback restores, and learningEnabled=false skips passive updates", () => {
  usePreferenceV3Store.getState().resetPreferences();
  useHomeVarietyStore.setState({ recentlyEatenByDishId: {} });

  const f = makeFixture("s11", "Sliced Fish Soup", "Pioneer Fish Soup", 400, {
    dish: { price: 8.5, rating: 4.5, reviewCount: 25 },
  });

  // 1. Temporary: too_expensive learns slot cap & snoozes 24h without permanent dislike
  usePreferenceV3Store.getState().recordFeedback(toPreferenceDishInput(f.dish, f.venue), {
    action: "dislike",
    reason: "too_expensive",
    slot: "lunch",
  });
  let st = usePreferenceV3Store.getState().state;
  assert.equal(st.penalties.dislikedDishIds[f.dish.id], undefined);
  assert.ok((st.slotBudgetCeilings?.lunch ?? 99) < 8.5);
  assert.ok(st.penalties.snoozedDishIds[f.dish.id] > Date.now());

  // 2. undoLastFeedback restores prior state
  usePreferenceV3Store.getState().undoLastFeedback();
  st = usePreferenceV3Store.getState().state;
  assert.equal(st.slotBudgetCeilings?.lunch, undefined);
  assert.equal(st.penalties.snoozedDishIds[f.dish.id], undefined);

  // 3. Temporary: not_hungry_for_this sets slot cooldown; already_eaten_recently sets eatenCooldown
  usePreferenceV3Store.getState().recordFeedback(toPreferenceDishInput(f.dish, f.venue), {
    action: "dislike",
    reason: "not_hungry_for_this",
    slot: "lunch",
  });
  assert.ok(usePreferenceV3Store.getState().state.penalties.slotCooldowns?.[f.dish.id]);
  usePreferenceV3Store.getState().undoLastFeedback();

  recordDishExplicitRejectSignal(
    f.dish,
    "already_eaten_recently",
    undefined,
    f.venue,
    "lunch",
    NOW,
  );
  assert.equal(useHomeVarietyStore.getState().recentlyEatenByDishId[f.dish.id], NOW);
  assert.equal(
    usePreferenceV3Store.getState().state.penalties.dislikedDishIds[f.dish.id],
    undefined,
  );

  // 4. learningEnabled=false skips passive save/like updates while honoring explicit dislike
  usePreferenceV3Store.getState().setLearningEnabled(false);
  const countBeforeDisabledSave = usePreferenceV3Store.getState().state.updateCount;
  recordDishSaveSignal(f.dish, f.venue);
  assert.equal(usePreferenceV3Store.getState().state.updateCount, countBeforeDisabledSave);

  recordDishExplicitRejectSignal(f.dish, "dietary", undefined, f.venue, "lunch", NOW);
  assert.ok(usePreferenceV3Store.getState().state.penalties.dislikedDishIds[f.dish.id]);
  usePreferenceV3Store.getState().setLearningEnabled(true);
});

test("Step 11: contextual ranker respects cooking method, slot budget, and foodOpenness", () => {
  usePreferenceV3Store.getState().resetPreferences();
  const soup = makeFixture("soup1", "Sliced Fish Soup", "Stall A", 500, {
    dish: { price: 5.5, rating: 4.5, reviewCount: 30, cookingMethod: "soup" },
  });
  const fried = makeFixture("fried1", "Crispy Fried Cutlet", "Stall B", 300, {
    dish: { price: 9.5, rating: 4.5, reviewCount: 30, cookingMethod: "fried" },
  });

  const pref = usePreferenceV3Store.getState().seedFromPreferences({
    likes: ["Sliced Fish Soup"],
    spiceLevel: "mild",
  });
  pref.weights["cook:soup"] = 1.6;
  pref.weights["cook:fried"] = -1.6;
  pref.slotBudgetCeilings = { lunch: 6.5 };

  const ranked = rankTopPicks({
    bites: [fried.bite, soup.bite],
    dishes: new Map([
      [soup.dish.id, soup.dish],
      [fried.dish.id, fried.dish],
    ]),
    venues: [soup.venue, fried.venue],
    hours: new Map([
      [soup.venue.id, "open"],
      [fried.venue.id, "open"],
    ]),
    gps: GPS,
    slot: "lunch",
    now: NOW,
    profile: makeProfile({
      tasteProfile: {
        vector: NEUTRAL,
        bitterTolerance: 5,
        fatAffinity: 5,
        textureArchetype: "mixed",
        neophiliaIndex: 8,
        spiceSeeking: 5,
        foodOpenness: "adventurous",
      },
    }),
    preferenceState: pref,
    previousShownIds: [],
    snoozed: {},
  });

  assert.equal(ranked.selected[0]?.dish.id, soup.dish.id);
});

test("Gate 5: cold-profile budget-only, adventurous hidden-gem, and favourites crowd-pleaser lift", () => {
  // 1) Budget-only user ranks comfortable S$5.50 main ahead of S$9.50 main with equal rating
  const cheap = makeFixture("bCheap", "Chicken Rice", "A", 400, {
    dish: { price: 5.5, rating: 4.4, reviewCount: 20 },
  });
  const pricey = makeFixture("bPricey", "Beef Steak", "B", 200, {
    dish: { price: 9.5, rating: 4.4, reviewCount: 20 },
  });
  const budgetRes = rankTopPicks({
    bites: [pricey.bite, cheap.bite],
    dishes: new Map([
      [cheap.dish.id, cheap.dish],
      [pricey.dish.id, pricey.dish],
    ]),
    venues: [cheap.venue, pricey.venue],
    hours: new Map([
      [cheap.venue.id, "open"],
      [pricey.venue.id, "open"],
    ]),
    gps: GPS,
    slot: "lunch",
    now: NOW,
    profile: makeProfile({ maxDishBudget: 10 }),
    preferenceState: createInitialPreferenceStateV3(),
    previousShownIds: [],
    snoozed: {},
  });
  assert.equal(budgetRes.selected[0]?.dish.id, cheap.dish.id);

  // 2) Cold-start adventurous user lifts low-review-count quality gem over mega-reviewed chain
  const gem = makeFixture("advGem", "Nasi Lemak", "A", 400, {
    dish: { price: 6.5, rating: 4.4, reviewCount: 3 },
  });
  const mega = makeFixture("advMega", "Laksa", "B", 250, {
    dish: { price: 6.5, rating: 4.4, reviewCount: 150 },
  });
  const gmHours = new Map<string, "open" | "unknown" | "closed">([
    [gem.venue.id, "open"],
    [mega.venue.id, "open"],
  ]);
  const advRes = rankTopPicks({
    bites: [mega.bite, gem.bite],
    dishes: new Map([
      [gem.dish.id, gem.dish],
      [mega.dish.id, mega.dish],
    ]),
    venues: [gem.venue, mega.venue],
    hours: gmHours,
    gps: GPS,
    slot: "lunch",
    now: NOW,
    profile: makeProfile({
      tasteProfile: {
        vector: NEUTRAL,
        bitterTolerance: 5,
        fatAffinity: 5,
        textureArchetype: "mixed",
        neophiliaIndex: 9,
        spiceSeeking: 5,
        foodOpenness: "adventurous",
      },
    }),
    preferenceState: createInitialPreferenceStateV3(),
    previousShownIds: [],
    snoozed: {},
  });
  assert.equal(advRes.selected[0]?.dish.id, gem.dish.id);

  // 3) Cold-start favourites user lifts proven high-volume crowd-favourite over unreviewed spot
  const favRes = rankTopPicks({
    bites: [gem.bite, mega.bite],
    dishes: new Map([
      [gem.dish.id, gem.dish],
      [mega.dish.id, mega.dish],
    ]),
    venues: [gem.venue, mega.venue],
    hours: gmHours,
    gps: GPS,
    slot: "lunch",
    now: NOW,
    profile: makeProfile({
      tasteProfile: {
        vector: NEUTRAL,
        bitterTolerance: 5,
        fatAffinity: 5,
        textureArchetype: "mixed",
        neophiliaIndex: 2,
        spiceSeeking: 5,
        foodOpenness: "favourites",
      },
    }),
    preferenceState: createInitialPreferenceStateV3(),
    previousShownIds: [],
    snoozed: {},
  });
  assert.equal(favRes.selected[0]?.dish.id, mega.dish.id);
});

function rankControlled(
  fixtures: ReturnType<typeof makeFixture>[],
  profile: Partial<UserProfile> = {},
  unknownHours: string[] = [],
) {
  return rankTopPicks({
    bites: fixtures.map((f) => f.bite),
    dishes: new Map(fixtures.map((f) => [f.dish.id, f.dish])),
    venues: fixtures.map((f) => f.venue),
    hours: new Map(
      fixtures.map(({ venue }) => [venue.id, unknownHours.includes(venue.id) ? "unknown" : "open"]),
    ),
    gps: GPS,
    slot: "lunch",
    now: NOW,
    profile: makeProfile(profile),
    preferenceState: createInitialPreferenceStateV3(),
    previousShownIds: [],
    snoozed: {},
  });
}

test("cold start uses a declared budget and confirmed opening status without guessing a budget", () => {
  const near = makeFixture("near", "Chicken Rice", "One", 120, {
    dish: { price: 9.9, rating: 4.55 },
  });
  const far = makeFixture("far", "Nasi Lemak", "Two", 800, {
    dish: { price: 5.5, rating: 4.5 },
  });
  for (const pool of [
    [near, far],
    [far, near],
  ]) {
    assert.equal(rankControlled(pool).selected[0].dish.id, near.dish.id);
    assert.equal(rankControlled(pool, { maxDishBudget: 10 }).selected[0].dish.id, far.dish.id);
    const unconfirmed = rankControlled(pool, {}, [near.venue.id]);
    assert.equal(unconfirmed.selected[0].dish.id, far.dish.id);
    assert.equal(unconfirmed.selected.length, 2);
  }
});

test("onboarding cuisine ids match whole words only", () => {
  const malay = makeFixture("a", "Mee Rebus", "One", 300, {
    dish: { cuisineTags: ["Malay food"] },
  });
  const malaysian = makeFixture("b", "Nasi Lemak", "Two", 150, {
    dish: { cuisineTags: ["Malaysian"] },
  });
  const result = rankControlled([malaysian, malay], { onboardingCuisineIds: ["Malay"] });
  assert.equal(result.selected[0].dish.id, malay.dish.id);
  assert.equal(result.eligible[1].breakdown.cuisineBudgetScore, 0);
});

test("estimated flavour evidence contributes proportionally without claiming a verified taste match", () => {
  const spicy = { ...NEUTRAL, spicy: 9 };
  const variants = [0, 0.3, 0.9].map((confidence, i) =>
    makeFixture(String(i), "Curry Rice", "One", 300, {
      dish: { tasteConfidence: confidence, tasteVector: spicy },
    }),
  );
  const result = rankControlled(variants, { tasteVector: spicy });
  const scores = result.eligible.map((item) => item.breakdown.tasteVectorScore);
  assert.deepEqual(scores, [1, 0.3, 0]);
  assert.doesNotMatch(result.eligible[1].reason ?? "", /palate|taste|spicy/i);
  assert.ok(
    rankControlled(variants).eligible.every((item) => item.breakdown.tasteVectorScore === 0),
  );
});

test("structured cooking and portion metadata survive scoring and sharing never fills a sparse slate", () => {
  const sharing = makeFixture("a", "Chicken Rice", "One", 200, {
    dish: { cookingMethod: "braised", portionType: "sharing" },
  });
  const structured = toPreferenceDishInput(sharing.dish, sharing.venue);
  assert.equal(structured.cookingMethod, "braised");
  assert.equal(structured.portionType, "sharing");
  assert.equal(rankControlled([sharing]).selected.length, 0);
});

test("a single brand can offer variety before repeating the same dish, even when selection order changes", () => {
  const pool = ["Chicken Rice", "Chicken Rice", "Fishball Noodles", "Egg Prata"].map((name, i) =>
    makeFixture(String(i), name, "The Same Kitchen", 100 + i * 30),
  );
  for (const order of [pool, [...pool].reverse()]) {
    const result = rankControlled(order);
    assert.deepEqual(
      result.selected.map((item) => item.dish.name),
      ["Chicken Rice", "Fishball Noodles", "Egg Prata"],
    );
  }
  assert.equal(rankControlled(pool.slice(0, 2)).selected.length, 2);
});

test("a quiz profile alone can reverse the lead on the exact same estimated menu", () => {
  const gentle = { ...NEUTRAL, spicy: 1, rich: 2 };
  const bold = { ...NEUTRAL, spicy: 9, rich: 8 };
  const pool = [gentle, bold].map((tasteVector, index) =>
    makeFixture(String(index), index === 0 ? "Rice Soup" : "Spicy Noodles", "One", 300, {
      dish: { tasteConfidence: 0.35, tasteVector },
    }),
  );
  for (const order of [pool, [...pool].reverse()]) {
    for (const [i, tasteVector] of [gentle, bold].entries()) {
      const result = rankControlled(order, { tasteVector });
      assert.equal(result.selected[0].dish.id, pool[i].dish.id);
      assert.equal(result.eligible.length, pool.length);
    }
  }
});

test("imageTieBreak (+0.025) breaks equal ties without overriding relevance and excludes AI/empty photos", () => {
  const withPhoto = makeFixture("photo", "Chicken Rice", "Stall A", 300, {
    dish: {
      imageUrl: "https://cdn.example.com/chicken-rice.jpg",
      mediaRightsStatus: "brand_official",
    },
  });
  const noPhoto = makeFixture("nophoto", "Roasted Duck Rice", "Stall B", 300, {
    dish: { imageUrl: "" },
    bite: { photoUrl: "" },
  });
  const aiPhoto = makeFixture("aiphoto", "Char Siew Rice", "Stall C", 300, {
    dish: {
      imageUrl: "https://media.usehungry.com/catalog/dish-assets/abc/v1/detail.webp",
      mediaRightsStatus: "ai_illustrative",
    },
    bite: {
      photoUrl: "https://media.usehungry.com/catalog/dish-assets/abc/v1/detail.webp",
    },
  });

  const tied = rankControlled([noPhoto, aiPhoto, withPhoto]);
  assert.equal(tied.selected[0]?.dish.id, "d-photo");
  const breakdownById = new Map(tied.eligible.map((item) => [item.dish.id, item.breakdown]));
  assert.equal(breakdownById.get("d-photo")?.imageTieBreak, 0.025);
  assert.equal(breakdownById.get("d-nophoto")?.imageTieBreak, 0);
  assert.equal(breakdownById.get("d-aiphoto")?.imageTieBreak, 0);

  // A meaningfully stronger taste match without a photo still beats a mismatched dish with a photo.
  const spicyTaste = { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 };
  const mildTaste = { sweet: 6, spicy: 1, sour: 2, salty: 4, rich: 2, aromatic: 4 };
  const strongNoPhoto = makeFixture("strong-nophoto", "Mala Xiang Guo", "Stall D", 300, {
    dish: { imageUrl: "", tasteVector: spicyTaste, tasteConfidence: 0.95 },
    bite: { photoUrl: "" },
  });
  const weakWithPhoto = makeFixture("weak-photo", "Plain Porridge", "Stall E", 300, {
    dish: {
      imageUrl: "https://cdn.example.com/porridge.jpg",
      mediaRightsStatus: "brand_official",
      tasteVector: mildTaste,
      tasteConfidence: 0.95,
    },
  });
  const tasteWins = rankControlled([weakWithPhoto, strongNoPhoto], { tasteVector: spicyTaste });
  assert.equal(tasteWins.selected[0]?.dish.id, "d-strong-nophoto");
});

test("assignDistinctSlateReasons avoids duplicate or axis-permuted reasons across 3 identical-profile picks", () => {
  const sharedTaste = { sweet: 2, spicy: 8, sour: 3, salty: 7, rich: 8, aromatic: 8 };
  const pool = [
    makeFixture("r1", "Mala Xiang Guo", "Stall One", 220, {
      dish: {
        tasteVector: sharedTaste,
        tasteTags: ["Spicy", "Rich"],
        cookingMethod: "stir_fry",
        price: 7.5,
      },
    }),
    makeFixture("r2", "Curry Chicken Rice", "Stall Two", 380, {
      dish: {
        tasteVector: sharedTaste,
        tasteTags: ["Spicy", "Rich"],
        cookingMethod: "braised",
        price: 5.5,
      },
    }),
    makeFixture("r3", "Laksa", "Stall Three", 610, {
      dish: {
        tasteVector: sharedTaste,
        tasteTags: ["Spicy", "Rich"],
        cookingMethod: "soup",
        price: 6.0,
      },
    }),
  ];
  const result = rankControlled(pool, { tasteVector: sharedTaste });
  assert.equal(result.selected.length, 3);
  const reasons = result.selected
    .map((item) => result.reasonsByDishId.get(item.dish.id))
    .filter((r): r is string => Boolean(r));
  assert.equal(reasons.length, 3);
  assert.equal(new Set(reasons.map((r) => r.trim().toLowerCase())).size, 3);
});

test("spicy and light users receive distinct Top 3 slates from an identical candidate pool with zero dietary violations", () => {
  const spicyTaste = { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 };
  const lightTaste = { sweet: 4, spicy: 1, sour: 2, salty: 4, rich: 2, aromatic: 5 };
  const pool = [
    makeFixture("s1", "Mala Xiang Guo", "Szechuan Wok", 250, {
      dish: { tasteVector: spicyTaste, tasteTags: ["Spicy", "Rich"], cuisineTags: ["Chinese"] },
    }),
    makeFixture("s2", "Curry Chicken Rice", "Curry Pot", 310, {
      dish: {
        tasteVector: { sweet: 3, spicy: 8, sour: 2, salty: 7, rich: 8, aromatic: 7 },
        tasteTags: ["Spicy"],
        cuisineTags: ["Local"],
      },
    }),
    makeFixture("s3", "Ayam Penyet", "Indo Grill", 420, {
      dish: {
        tasteVector: { sweet: 3, spicy: 9, sour: 3, salty: 6, rich: 7, aromatic: 8 },
        tasteTags: ["Spicy"],
        cuisineTags: ["Indonesian"],
        dietaryFlags: ["halal"],
      },
    }),
    makeFixture("l1", "Sliced Fish Soup", "Harbour Soup", 260, {
      dish: { tasteVector: lightTaste, tasteTags: ["Light", "Savory"], cuisineTags: ["Teochew"] },
    }),
    makeFixture("l2", "Chicken Porridge", "Comfort Congee", 330, {
      dish: {
        tasteVector: { sweet: 4, spicy: 1, sour: 1, salty: 4, rich: 2, aromatic: 4 },
        tasteTags: ["Light"],
        cuisineTags: ["Cantonese"],
      },
    }),
    makeFixture("l3", "Yong Tau Foo", "Clear Broth YTF", 410, {
      dish: {
        tasteVector: { sweet: 3, spicy: 1, sour: 2, salty: 4, rich: 2, aromatic: 5 },
        tasteTags: ["Light"],
        cuisineTags: ["Hakka"],
      },
    }),
  ];

  const spicyResult = rankControlled(pool, { tasteVector: spicyTaste });
  const lightResult = rankControlled(pool, { tasteVector: lightTaste });

  assert.deepEqual(spicyResult.selected.map((i) => i.dish.id).sort(), ["d-s1", "d-s2", "d-s3"]);
  assert.deepEqual(lightResult.selected.map((i) => i.dish.id).sort(), ["d-l1", "d-l2", "d-l3"]);
  const overlap = spicyResult.selected.filter((s) =>
    lightResult.selected.some((l) => l.dish.id === s.dish.id),
  );
  assert.equal(overlap.length, 0);
});
