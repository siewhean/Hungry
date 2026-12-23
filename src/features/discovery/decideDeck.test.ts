import assert from "node:assert/strict";
import test from "node:test";

import { dishes } from "@/lib/services/mock/data";
import type { DishDetail, TasteVector } from "@/types/domain";

import {
  createDeck,
  decideCardTags,
  decideFoodTypeKey,
  decideMealTitle,
  decideOpenTag,
  decideReasonChip,
  decideWalkLabel,
  decideWalkMinutes,
  downrankToast,
  matchingStalls,
  normalizeDishName,
  rerankDeck,
  swipeDeck,
  undoDeck,
  type DecideReasonContext,
} from "./decideDeck";

const NEUTRAL: TasteVector = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
const base = dishes[0]!;

function dish(id: string, overrides: Partial<DishDetail> = {}): DishDetail {
  return {
    ...base,
    id,
    venueId: `venue-${id}`,
    name: `Dish ${id}`,
    foodTypeTag: undefined,
    cuisineTags: [],
    dietaryFlags: [],
    tasteVector: NEUTRAL,
    tasteConfidence: 0,
    rating: 4,
    reviewCount: 0,
    distanceMeters: 400,
    price: 5,
    ...overrides,
  };
}

/** 2026-12-08 at hh:mm in Singapore (UTC+8). */
const sg = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 8, hh - 8, mm));

test("the title follows the Singapore clock", () => {
  assert.equal(decideMealTitle(sg(5)), "Breakfast");
  assert.equal(decideMealTitle(sg(10, 59)), "Breakfast");
  assert.equal(decideMealTitle(sg(11)), "Lunch");
  assert.equal(decideMealTitle(sg(14, 59)), "Lunch");
  assert.equal(decideMealTitle(sg(15)), "Tea time");
  assert.equal(decideMealTitle(sg(17, 29)), "Tea time");
  assert.equal(decideMealTitle(sg(17, 30)), "Dinner");
  assert.equal(decideMealTitle(sg(21, 29)), "Dinner");
  assert.equal(decideMealTitle(sg(21, 30)), "Supper");
  assert.equal(decideMealTitle(sg(4, 59)), "Supper");
  assert.equal(downrankToast("laksa", sg(19)), "Got it, fewer laksa tonight");
  assert.equal(downrankToast("laksa", sg(12)), "Got it, fewer laksa today");
});

test("walking time is about 80 m a minute, never 0, and absent with no distance", () => {
  assert.equal(decideWalkMinutes(480), 6);
  assert.equal(decideWalkMinutes(20), 1);
  assert.equal(decideWalkMinutes(0), undefined);
  assert.equal(decideWalkMinutes(Number.NaN), undefined);
  assert.equal(decideWalkLabel(480), "6 min walk");
  assert.equal(decideWalkLabel(-1), undefined);
});

test("the open tag says till when, closing soon, or when it opens", () => {
  const now = sg(18);
  assert.equal(decideOpenTag({ status: "open", detail: "Closes 10pm" }, now), "Open till 10pm");
  assert.equal(decideOpenTag({ status: "open", detail: "Closes 6:30pm" }, now), "Closes 6:30pm");
  assert.equal(decideOpenTag({ status: "open", detail: "Open 24 hours" }, now), "Open 24 hours");
  assert.equal(decideOpenTag({ status: "open" }, now), "Open now");
  assert.equal(decideOpenTag({ status: "closed", detail: "Opens 7am" }, now), "Opens 7am");
  assert.equal(decideOpenTag({ status: "closed" }, now), "Closed");
  assert.equal(decideOpenTag({ status: "unknown" }, now), undefined);
  assert.equal(decideOpenTag(undefined, now), undefined);
});

test("a card has exactly price, walk and a third tag; Halal only when hours are unknown", () => {
  const halal = dish("h", { dietaryFlags: ["halal"], price: 4.5, distanceMeters: 480 });
  assert.deepEqual(decideCardTags(halal, undefined, sg(18)), {
    price: "S$4.50",
    walk: "6 min walk",
    third: "Halal",
  });
  assert.equal(
    decideCardTags(halal, { status: "open", detail: "Closes 10pm" }, sg(18)).third,
    "Open till 10pm",
  );
  assert.deepEqual(decideCardTags(dish("x", { price: 0, priceRange: "" }), undefined), {
    price: "Price not listed",
    walk: "5 min walk",
    third: undefined,
  });
});

const context = (overrides: Partial<DecideReasonContext> = {}): DecideReasonContext => ({
  saved: [],
  liked: [],
  tasteVector: NEUTRAL,
  hasTasteProfile: false,
  isExploration: false,
  ...overrides,
});

test("the reason chip uses real signals only, in order", () => {
  const laksa = dish("l", { name: "Curry Laksa", foodTypeTag: "Laksa" });
  const savedLaksa = dish("s", { name: "Katong Laksa", foodTypeTag: "laksa" });
  const chickenRice = dish("c", { name: "Chicken Rice (Large)" });
  const savedChickenRice = dish("sc", { name: "Chicken rice" });

  assert.equal(
    decideReasonChip({ ...laksa, rating: 4.4, reviewCount: 12 }, context()),
    "Popular near you",
  );
  assert.equal(
    decideReasonChip({ ...laksa, rating: 0, reviewCount: 0 }, context()),
    "Close to you",
    "a dish nobody rated is not popular",
  );
  assert.equal(
    decideReasonChip(laksa, context({ isExploration: true, saved: [savedLaksa] })),
    "New for you: laksa",
  );
  assert.equal(
    decideReasonChip(laksa, context({ saved: [savedLaksa] })),
    "Like the katong laksa you saved",
  );
  assert.equal(
    decideReasonChip(chickenRice, context({ saved: [savedChickenRice] })),
    "Like the chicken rice you saved",
  );
  assert.equal(decideReasonChip(laksa, context({ saved: [laksa] })), "You saved this one");
  assert.equal(
    decideReasonChip(laksa, context({ liked: [savedLaksa] })),
    "Like the katong laksa you liked",
  );
});

test("a taste reason needs a trusted profile and verified dish tags", () => {
  const user: TasteVector = { ...NEUTRAL, spicy: 9, rich: 8, sweet: 7 };
  const spicyRich = { ...NEUTRAL, spicy: 8, rich: 8 };
  const verified = dish("v", { tasteVector: spicyRich, tasteConfidence: 1 });
  const estimated = dish("e", { tasteVector: spicyRich, tasteConfidence: 0.3 });
  const trusted = context({ hasTasteProfile: true, tasteVector: user });

  assert.equal(decideReasonChip(verified, trusted), "You like spicy and rich");
  assert.equal(
    decideReasonChip(
      dish("v1", { tasteVector: { ...NEUTRAL, spicy: 8 }, tasteConfidence: 1 }),
      trusted,
    ),
    "You like it spicy",
  );
  assert.equal(decideReasonChip(estimated, trusted), "Likely your taste");
  assert.equal(
    decideReasonChip(verified, context({ tasteVector: user })),
    "Close to you",
    "no taste claim without a trusted profile",
  );
});

test("food types and dish names are compared loosely", () => {
  assert.equal(decideFoodTypeKey({ foodTypeTag: " Laksa ", cuisineTags: [] }), "laksa");
  assert.equal(decideFoodTypeKey({ foodTypeTag: undefined, cuisineTags: ["Malay"] }), "malay");
  assert.equal(decideFoodTypeKey({ foodTypeTag: undefined, cuisineTags: [] }), undefined);
  assert.equal(normalizeDishName("Chicken Rice (Large)"), "chicken rice");
  assert.equal(normalizeDishName("Chicken-Rice!"), "chicken rice");
});

test("swiping records once per direction; undo puts the card back without a second signal", () => {
  let deck = createDeck(["a", "b", "c"]);
  const first = swipeDeck(deck, "left", "laksa");
  assert.equal(first.shouldRecord, true);
  assert.deepEqual(first.swipe, { dishId: "a", direction: "left", position: 0, typeKey: "laksa" });
  deck = first.state;
  assert.deepEqual(deck.order, ["b", "c"]);

  const undone = undoDeck(deck);
  assert.equal(undone.undone?.dishId, "a");
  deck = undone.state;
  assert.deepEqual(deck.order, ["a", "b", "c"]);
  assert.equal(deck.leftByType.laksa, 0, "the left count is taken back");
  assert.equal(deck.swipes.length, 0);

  const again = swipeDeck(deck, "left", "laksa");
  assert.equal(again.shouldRecord, false, "same way again: nothing new to send");
  assert.equal(again.swipe?.position, 0);
  const other = swipeDeck(undoDeck(again.state).state, "right", "laksa");
  assert.equal(other.shouldRecord, true, "the other way is new information");
  assert.deepEqual(other.state.likedTypes, ["laksa"]);
  assert.deepEqual(undoDeck(other.state).state.likedTypes, []);

  assert.deepEqual(undoDeck(createDeck([])).state.order, []);
  assert.equal(swipeDeck(createDeck([]), "left").shouldRecord, false);
});

test("three left swipes on one food type push it to the back for the session", () => {
  const pool = [
    dish("l1", { foodTypeTag: "Laksa" }),
    dish("l2", { foodTypeTag: "Laksa" }),
    dish("l3", { foodTypeTag: "Laksa" }),
    dish("l4", { foodTypeTag: "Laksa" }),
    dish("r1", { foodTypeTag: "Rice" }),
  ];
  const byId = new Map(pool.map((item) => [item.id, item]));
  const ctx = {
    dishById: byId,
    tasteVector: NEUTRAL,
    useTaste: false,
    knownTypes: new Set<string>(),
    isClosed: () => false,
  };
  let deck = createDeck(pool.map((item) => item.id));
  const toasts: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const result = swipeDeck(deck, "left", "laksa");
    if (result.newlyDownranked) toasts.push(result.newlyDownranked);
    deck = rerankDeck(result.state, ctx);
  }
  assert.deepEqual(toasts, ["laksa"]);
  assert.deepEqual(deck.order, ["r1", "l4"]);
  // Undo keeps the downrank (the toast was already shown) and does not toast again.
  const back = undoDeck(deck).state;
  assert.deepEqual(back.downranked, ["laksa"]);
  assert.equal(swipeDeck(back, "left", "laksa").newlyDownranked, undefined);
});

test("the rerank keeps open stalls first, orders by the updated taste, and keeps one in six new", () => {
  const spicy: TasteVector = { ...NEUTRAL, spicy: 10 };
  const pool = [
    dish("closed", { tasteVector: spicy, tasteConfidence: 1, foodTypeTag: "Rice" }),
    dish("mild", { tasteVector: NEUTRAL, tasteConfidence: 1, foodTypeTag: "Rice" }),
    dish("hot", { tasteVector: spicy, tasteConfidence: 1, foodTypeTag: "Rice" }),
  ];
  const byId = new Map(pool.map((item) => [item.id, item]));
  const ranked = rerankDeck(createDeck(pool.map((item) => item.id)), {
    dishById: byId,
    tasteVector: spicy,
    useTaste: true,
    knownTypes: new Set(),
    isClosed: (item) => item.id === "closed",
  });
  assert.deepEqual(ranked.order, ["hot", "mild", "closed"]);

  const many = [
    ...Array.from({ length: 8 }, (_, index) => dish(`k${index}`, { foodTypeTag: "Rice" })),
    dish("new", { foodTypeTag: "Laksa" }),
  ];
  const manyById = new Map(many.map((item) => [item.id, item]));
  const explored = rerankDeck(createDeck(many.map((item) => item.id)), {
    dishById: manyById,
    tasteVector: NEUTRAL,
    useTaste: false,
    knownTypes: new Set(["rice"]),
    isClosed: () => false,
  });
  assert.equal(explored.order[5], "new", "the sixth card is new for you");
  assert.deepEqual(explored.exploration, ["new"]);
  // Counted over the session: after one swipe, the new card is due one slot sooner.
  const swiped = swipeDeck(explored, "left", "rice").state;
  const next = rerankDeck(swiped, {
    dishById: manyById,
    tasteVector: NEUTRAL,
    useTaste: false,
    knownTypes: new Set(["rice"]),
    isClosed: () => false,
  });
  assert.equal(next.order[4], "new");
  // With no known favourites everything is new, so no card is singled out.
  const fresh = rerankDeck(createDeck(many.map((item) => item.id)), {
    dishById: manyById,
    tasteVector: NEUTRAL,
    useTaste: false,
    knownTypes: new Set(),
    isClosed: () => false,
  });
  assert.deepEqual(fresh.exploration, []);
});

test("the match view lists the swiped stall first, then the nearest others selling it", () => {
  const swiped = dish("a", { name: "Chicken Rice", venueId: "v1", distanceMeters: 300 });
  const pool = [
    swiped,
    dish("b", { name: "chicken rice (large)", venueId: "v2", distanceMeters: 900 }),
    dish("c", { name: "Chicken Rice", venueId: "v3", distanceMeters: 200 }),
    dish("d", { name: "Chicken Rice", venueId: "v3", distanceMeters: 200 }),
    dish("e", { name: "Chicken Rice", venueId: "v1", distanceMeters: 300 }),
    dish("f", { name: "Laksa", venueId: "v4", distanceMeters: 50 }),
    dish("g", { name: "Chicken Rice", venueId: "v5", distanceMeters: 1200 }),
  ];
  assert.deepEqual(
    matchingStalls(swiped, pool).map((item) => item.id),
    ["a", "c", "b"],
  );
  assert.deepEqual(
    matchingStalls(swiped, [swiped]).map((item) => item.id),
    ["a"],
  );
});
