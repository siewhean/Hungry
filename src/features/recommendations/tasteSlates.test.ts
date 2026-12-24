import assert from "node:assert/strict";
import test from "node:test";

import type { RankedRecommendation, RecommendationSlateRequest } from "@/lib/services/types";
import type { DishDetail, TasteVector } from "@/types/domain";

import {
  TASTE_SEARCH_RADIUS_METERS,
  WORTH_THE_TRIP_RADIUS_METERS,
  loadTasteSearch,
  loadWorthTheTrip,
  pickTasteSearch,
  pickWorthTheTrip,
  tasteSearchKey,
  worthTheTripKey,
} from "./tasteSlates";

const PALATE: TasteVector = { sweet: 4, spicy: 8, sour: 5, salty: 6, rich: 7, aromatic: 6 };
const TAGGED: TasteVector = { sweet: 3, spicy: 8, sour: 4, salty: 6, rich: 8, aromatic: 6 };
const POINT = { latitude: 1.3, longitude: 103.8 };

function item(
  id: string,
  venueId: string,
  options: {
    rating?: number;
    reviews?: number;
    confidence?: number;
    match?: number;
    name?: string;
    stall?: string;
  } = {},
): RankedRecommendation {
  const dish = {
    id,
    venueId,
    name: options.name ?? id,
    venueName: options.stall ?? venueId,
    rating: options.rating ?? 0,
    reviewCount: options.reviews ?? 0,
    tasteVector: TAGGED,
    tasteConfidence: options.confidence ?? 0.3,
  } as unknown as DishDetail;
  return {
    dish,
    matchScore: 0,
    matchPercent: options.match ?? 70,
    matchReason: "",
    isSerendipitous: false,
  };
}

test("Worth the trip never sends a diner across town for a side, drink or dessert", () => {
  const picks = pickWorthTheTrip(
    ["Teh Tarik", "Prata Kosong", "Mango Pudding", "Nasi Lemak"].map((name) =>
      item(name, `v-${name}`, { rating: 4.8, reviews: 20 }),
    ),
    new Set(),
  );
  assert.deepEqual(
    picks.map((dish) => dish.name),
    ["Prata Kosong", "Nasi Lemak"],
  );
});

test("Worth the trip keeps well-reviewed or strongly matched dishes beyond the nearby stalls", () => {
  const picks = pickWorthTheTrip(
    [
      item("near", "v-near", { rating: 4.8, reviews: 20 }),
      item("reviewed", "v1", { rating: 4.5, reviews: 5 }),
      item("same-stall", "v1", { rating: 4.9, reviews: 9 }),
      item("thin", "v2", { rating: 4.9, reviews: 1 }),
      item("estimate-match", "v3", { match: 95 }),
      item("verified-match", "v4", { confidence: 0.9, match: 85 }),
    ],
    new Set(["v-near"]),
  );
  assert.deepEqual(
    picks.map((dish) => dish.id),
    ["reviewed", "verified-match"],
  );
});

test("search by taste keeps dishes that fit the palate, one per stall", () => {
  const picks = pickTasteSearch([
    item("a", "v1", { match: 90 }),
    item("b", "v1", { match: 88 }),
    item("c", "v2", { match: 40 }),
    item("d", "v3", { match: 65 }),
  ]);
  assert.deepEqual(
    picks.map((dish) => dish.id),
    ["a", "d"],
  );
});

test("a dish nobody has rated is judged on the 80 points it can reach", () => {
  const unrated = [
    item("strong", "v1", { confidence: 0.9, match: 64 }),
    item("weak", "v2", { confidence: 0.9, match: 63 }),
    item("rated", "v3", { confidence: 0.9, match: 79, rating: 3, reviews: 2 }),
  ];
  assert.deepEqual(
    pickWorthTheTrip(unrated, new Set()).map((dish) => dish.id),
    ["strong"],
  );
  assert.deepEqual(
    pickTasteSearch([item("fits", "v1", { match: 48 }), item("not", "v2", { match: 47 })]).map(
      (dish) => dish.id,
    ),
    ["fits"],
  );
});

test("a chain or a dish name is suggested once, however many outlets it has", () => {
  const picks = pickTasteSearch([
    item("a", "v1", { match: 70, name: "Spicy Noodle", stall: "Din Tai Fung" }),
    item("b", "v2", { match: 69, name: "Spicy Noodle", stall: "Din Tai Fung" }),
    item("c", "v3", { match: 68, name: "Wanton", stall: "din tai fung " }),
    item("d", "v4", { match: 67, name: "Basil Rice", stall: "Kaffe & Toast KKH" }),
    item("e", "v5", { match: 66, name: "Basil Rice", stall: "Kaffe & Toast SGH" }),
  ]);
  assert.deepEqual(
    picks.map((dish) => dish.id),
    ["a", "d"],
  );
});

test("loaders send the palate, radius and query to one slate read", async () => {
  const requests: RecommendationSlateRequest[] = [];
  const service = {
    getSlate: async (request: RecommendationSlateRequest) => {
      requests.push(request);
      return { surface: request.surface, generatedAt: "", items: [item("a", "v1", { match: 90 })] };
    },
  };
  assert.deepEqual(await loadWorthTheTrip(service, PALATE, POINT, new Set()), []);
  const search = await loadTasteSearch(service, PALATE, "laksa", POINT, ["halal"]);
  assert.deepEqual(
    search.map((dish) => dish.id),
    ["a"],
  );
  assert.equal(requests[0].radiusMeters, WORTH_THE_TRIP_RADIUS_METERS);
  assert.equal(requests[0].tasteProfile, PALATE);
  assert.equal(requests[0].liveOnly, true);
  assert.equal(requests[1].radiusMeters, TASTE_SEARCH_RADIUS_METERS);
  assert.equal(requests[1].query, "laksa");
  assert.deepEqual(requests[1].dietaryFlags, ["halal"]);
});

test("reads are keyed on what they depend on and skipped without a palate, point or query", () => {
  assert.equal(worthTheTripKey(undefined, POINT, []), undefined);
  assert.equal(worthTheTripKey(PALATE, undefined, []), undefined);
  assert.equal(
    worthTheTripKey(PALATE, POINT, ["b", "a"]),
    worthTheTripKey(PALATE, POINT, ["a", "b"]),
  );
  assert.notEqual(
    worthTheTripKey(PALATE, POINT, ["a"]),
    worthTheTripKey(PALATE, POINT, ["a", "c"]),
  );
  assert.equal(tasteSearchKey(PALATE, " l ", POINT), undefined);
  assert.equal(tasteSearchKey(undefined, "laksa", POINT), undefined);
  assert.equal(tasteSearchKey(PALATE, "Laksa ", POINT), tasteSearchKey(PALATE, "laksa", POINT));
  assert.notEqual(
    tasteSearchKey(PALATE, "laksa", POINT, ["halal"]),
    tasteSearchKey(PALATE, "laksa", POINT),
  );
});
