import assert from "node:assert/strict";
import test from "node:test";
import { dishes, venues } from "@/lib/services/mock/data";
import { searchResultToDiscoverBite } from "./bites";
import { chooseTopPicks, eligibleTopPicks, pickDistance } from "./topPicks";

const north = (meters: number) => ({
  latitude: (meters * 180) / (6371000 * Math.PI),
  longitude: 103,
});
const gps = north(0);
const dish = {
  ...dishes[0]!,
  venuePin: north(450),
  dietaryClaims: [
    {
      requirement: "pork_free" as const,
      status: "verified" as const,
      scope: "dish" as const,
      sourceType: "merchant_declaration" as const,
      sourceReference: "test-source",
      verifiedAt: "1970-01-01T00:00:00Z",
    },
  ],
};
const venue = venues.find((v) => v.id === dish.venueId)!;
const bite = searchResultToDiscoverBite({ dish, score: 1 }, 0);
type Context = Parameters<typeof eligibleTopPicks>[1];
const context: Context = {
  gps,
  venues: [venue],
  dishes: new Map([[dish.id, dish]]),
  hours: new Map(),
  slot: "lunch",
  now: 100,
  requirements: ["pork_free"],
  snoozed: {},
};
const picks = (patch: Partial<Context>) => eligibleTopPicks([bite, bite], { ...context, ...patch });

test("Top 3 never rounds a pin outside 1 km into range", () => {
  assert.equal(pickDistance(gps, north(999.9), undefined), 1000);
  assert.equal(pickDistance(gps, north(1000), undefined), 1000);
  assert.equal(pickDistance(gps, north(1000.1), gps, 1), undefined);
  assert.equal(pickDistance(gps, undefined, north(100), 950), undefined);
  assert.equal(pickDistance(gps, undefined, gps, 999), 1000);
  assert.equal(pickDistance(gps, undefined, gps), undefined);
  assert.equal(pickDistance(gps, undefined, gps, 0), undefined);
});

test("Top 3 keeps partial results, respects hard constraints and never duplicates", () => {
  assert.deepEqual(
    picks({}).map((b) => b.dishId),
    [dish.id],
  );
  for (const patch of [
    { gps: undefined },
    { dishes: new Map([[dish.id, { ...dish, dietaryClaims: [] }]]) },
    { slot: "breakfast" },
    { requirements: ["vegetarian"] },
    { maxPrice: dish.price - 1 },
    { snoozed: { [dish.id]: 101 } },
    { venues: [] },
    { hours: new Map([[venue.id, "closed"]]) },
    { dishes: new Map([[dish.id, { ...dish, availabilityFlags: ["sold_out"] }]]) },
  ] satisfies Partial<Context>[])
    assert.equal(picks(patch).length, 0, JSON.stringify(patch));
});

test("late-night noodles require confirmed open hours", () => {
  const noodle = dishes.find((d) => /laksa/i.test(d.name))!;
  assert.ok(noodle);
  const meal = { ...dish, name: noodle.name };
  const candidate = searchResultToDiscoverBite({ dish: meal, score: 1 }, 0);
  const ctx = { ...context, dishes: new Map([[meal.id, meal]]), slot: "supper" as const };
  assert.equal(eligibleTopPicks([candidate], ctx).length, 0);
  assert.equal(
    eligibleTopPicks([candidate], { ...ctx, hours: new Map([[venue.id, "open"]]) }).length,
    1,
  );
});

test("refresh leads with an unseen eligible dish and caps the list", () => {
  const pool = dishes
    .slice(0, 4)
    .map((d, i) => searchResultToDiscoverBite({ dish: d, score: 4 - i }, i));
  const first = chooseTopPicks(pool, []).map((b) => b.dishId);
  assert.equal(first.length, 3);
  assert.ok(!first.includes(chooseTopPicks(pool, first)[0]!.dishId));
});

test("mandatory 999 / 1000 / 1001 m and building-centroid uncertainty boundaries", () => {
  // Exact stall pin boundaries (allow 1e-12 Haversine ceil epsilon on 999.0 m)
  const d999 = pickDistance(gps, north(999), undefined, undefined, "venue");
  assert.ok(d999 !== undefined && d999 >= 999 && d999 <= 1000);
  assert.equal(pickDistance(gps, north(1000), undefined, undefined, "venue"), 1000);
  assert.equal(pickDistance(gps, north(1001), undefined, undefined, "venue"), undefined);

  // Building centroid adds 80 m uncertainty buffer so borderline mall centroids cannot leak past 1 km
  const d900b = pickDistance(gps, north(900), undefined, undefined, "building");
  assert.ok(d900b !== undefined && d900b >= 980 && d900b <= 981);
  assert.equal(pickDistance(gps, north(950), undefined, undefined, "building"), undefined);
});

test("multi-dish stall retrieval surfaces eligible main meals when 1st dish is a drink or bundle", () => {
  const drinkDish = {
    ...dish,
    id: "dish-drink-first",
    name: "Iced Soy Latte",
    course: "Drink",
    venuePin: north(200),
  };
  const mainDish = {
    ...dish,
    id: "dish-main-second",
    name: "Signature Ayam Penyet Set",
    course: "Main",
    venuePin: north(200),
  };
  const drinkBite = searchResultToDiscoverBite({ dish: drinkDish, score: 10 }, 0);
  const mainBite = searchResultToDiscoverBite({ dish: mainDish, score: 8 }, 1);
  const result = eligibleTopPicks([drinkBite, mainBite], {
    ...context,
    slot: "dinner",
    requirements: [],
    dishes: new Map([
      [drinkDish.id, drinkDish],
      [mainDish.id, mainDish],
    ]),
  });
  assert.deepEqual(
    result.map((b) => b.dishId),
    ["dish-main-second"],
  );
});

test("uncertainty applies to grid-only building distances too, invalid coordinates fail closed", () => {
  assert.equal(pickDistance(gps, undefined, gps, 950, "building"), undefined);
  assert.equal(pickDistance(gps, undefined, gps, 900, "building"), 981);
  for (const latitude of [null, "0", NaN, Infinity]) {
    assert.equal(
      pickDistance({ ...gps, latitude: latitude as number }, north(100), undefined),
      undefined,
    );
    assert.equal(pickDistance(gps, { ...gps, latitude: latitude as number }, undefined), undefined);
  }
});

test("diagnostics report one first exclusion per rejected candidate", () => {
  const reasons: string[] = [];
  const onReject = (reason: string) => reasons.push(reason);
  assert.equal(picks({ onReject }).length, 1);
  picks({ onReject, gps: undefined });
  picks({ onReject, requirements: ["vegetarian"], maxPrice: 0.01 });
  assert.deepEqual(reasons, ["duplicate", "location", "location", "dietary", "dietary"]);
});
