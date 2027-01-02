// The Top 3 picks and Featured stalls reads, against the real Supabase service with a fake client:
// what a row must hold to be shown, and what the app does when the server refuses or lags behind.

import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();
let service: (typeof import("./supabaseService"))["supabaseService"];

before(async () => {
  const { setConfiguredDataSource } = await import("./client");
  setConfiguredDataSource("supabase");
  service = (await import("./supabaseService")).supabaseService;
});

beforeEach(() => {
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.tables = {};
  fake.rpc = { get_venue_closures: () => ({ data: [], error: null }) };
});

const row = (venue: string, dish: string, extra: Record<string, unknown> = {}) => ({
  venue_id: venue,
  dish_id: dish,
  venue_name: `Stall ${venue}`,
  dish_name: `Dish ${dish}`,
  building_id: "b1",
  building_name: "Maxwell Food Centre",
  venue_latitude: 1.2804,
  venue_longitude: 103.8447,
  coordinate_source: "venue",
  availability_flags: [],
  distance_meters: 120,
  rating: 4.5,
  review_count: 9,
  price: 6,
  image_url: `https://cdn.example.sg/${dish}.jpg`,
  dietary_flags: ["halal"],
  ...extra,
});

const picks = (rows: unknown[]) => {
  fake.rpc.get_top_picks_nearby_v1 = () => ({ data: rows as never, error: null });
  fake.tables.dishes = () => ({
    data: (rows as Record<string, unknown>[]).map((r) => ({
      id: r.dish_id,
      venue_id: r.venue_id,
      description: r.description ?? null,
      ingredients: r.ingredients ?? null,
      allergens: r.allergens ?? null,
      possible_cross_contact: r.possible_cross_contact ?? null,
      certification_status: r.certification_status ?? "muis_halal",
      certification_scope: r.certification_scope ?? "outlet",
      certification_expiry_date: r.certification_expiry_date ?? null,
      dietary_claims: r.dietary_claims ?? [
        {
          dish_id: r.dish_id,
          venue_id: r.venue_id,
          requirement: "halal",
          status: "verified",
          source_type: "certification",
          scope: "outlet",
        },
      ],
    })),
    error: null,
  });
  return service.discovery.listTopPicksNearby!({
    lat: 1.2804,
    lng: 103.8447,
    mealSlot: "lunch",
    dietaryFlags: ["halal"],
    maxPrice: 12,
  });
};

test("picks carry the stall's own pin, the meal facts and the diet evidence of the row", async () => {
  const feed = await picks([
    row("v1", "d1", {
      taste_vector: { sweet: 1, spicy: 12, sour: 2, salty: 3, rich: 4, aromatic: 5 },
      taste_confidence: 0.8,
      meal_slots: ["lunch", "brunch"],
      is_standalone_meal: true,
      is_sharing_bundle: false,
      meal_classification_source: "manual",
      meal_classification_confidence: 0.9,
      product_type: "prepared_food",
      course_type: "main",
      ingredients: ["rice", "chicken"],
      allergens: ["egg"],
      certification_status: "muis_halal",
      certification_scope: "outlet",
      dietary_evidence_level: "certified",
      dietary_claims: [
        {
          dish_id: "d1",
          venue_id: "v1",
          requirement: "halal",
          status: "verified",
          source_type: "certification",
          scope: "outlet",
        },
        { requirement: "halal", status: "made up", source_type: "certification" },
        "not a claim",
      ],
    }),
  ]);
  const { dish } = feed!.results[0]!;
  assert.deepEqual(dish.venuePin, { latitude: 1.2804, longitude: 103.8447 });
  assert.equal(dish.tasteVector.spicy, 10, "a taste stays on the 0 to 10 scale");
  assert.deepEqual(dish.mealSlots, ["lunch"]);
  assert.equal(dish.mealClassificationSource, "manual");
  assert.equal(dish.certificationStatus, "muis_halal");
  assert.deepEqual(dish.ingredients, ["rice", "chicken"]);
  assert.equal(dish.dietaryClaims?.length, 1, "a claim that makes no sense is left out");
  assert.deepEqual(feed!.availabilityCheckedIds, ["d1"]);
  assert.equal(feed!.needsEnrichment, false);
  const call = fake.callsTo("get_top_picks_nearby_v1")[0]!.args;
  assert.deepEqual(
    [call.p_meal_slot, call.p_dietary_flags, call.p_max_price, call.p_radius_meters],
    ["lunch", ["halal"], 12, 1000],
  );
});

test("a pick without a real pin or a checked availability is not shown", async () => {
  const feed = await picks([
    row("v1", "ok"),
    row("v2", "nopin", { venue_latitude: null }),
    row("v3", "zero", { venue_latitude: 0, venue_longitude: 0 }),
    row("v4", "guess", { coordinate_source: "area" }),
    row("v5", "unchecked", { availability_flags: null }),
  ]);
  assert.deepEqual(
    feed!.results.map(({ dish }) => dish.id),
    ["ok"],
  );
});

test("picks whose closures cannot be read are marked as unchecked, and a broken row is an error", async () => {
  fake.rpc.get_venue_closures = () => ({ data: null, error: { message: "timeout" } });
  const original = console.warn;
  console.warn = () => undefined;
  try {
    const feed = await picks([row("v1", "d1")]);
    assert.equal(feed!.availabilityCheckedIds, undefined);
    assert.equal(feed!.needsEnrichment, true);
  } finally {
    console.warn = original;
  }
  await assert.rejects(picks([row("", "d1")]), /missing dish or venue/);
});

const featured = (extra: Record<string, unknown> = {}) =>
  service.discovery.listFeaturedStallsNearby!({ lat: 1.28, lng: 103.84, ...extra });

test("featured stalls group each stall's dishes and keep the photo's rights and quality", async () => {
  fake.rpc.get_featured_stalls_nearby_v1 = () => ({
    data: [
      row("v1", "d1", {
        google_rating: 4.4,
        google_review_count: 80,
        media_rights_status: "brand_official",
        image_quality_score: 82,
        hero_eligible: true,
        perceptual_hash: "00ff00ff00ff00ff",
        taste_vector: { sweet: 1, spicy: 2, sour: 3, salty: 4, rich: 5, aromatic: 6 },
        ingredients: ["prawn"],
      }),
      row("v1", "d2"),
      row("v2", "d3"),
      row("", "d4"),
    ],
    error: null,
  });
  const result = await featured({ radiusMeters: 90_000 });
  assert.deepEqual(
    result!.venues.map(({ id, googleRating }) => [id, googleRating]),
    [
      ["v1", 4.4],
      ["v2", undefined],
    ],
  );
  const [first, second] = result!.dishesByVenueId.v1!;
  assert.deepEqual(
    [first!.mediaRightsStatus, first!.imageQualityScore, first!.heroEligible],
    ["brand_official", 82, true],
  );
  assert.deepEqual(first!.ingredients, ["prawn"], "what is in it can rule it out for a diner");
  assert.equal(second!.heroEligible, undefined);
  assert.equal(result!.rawVenueCount, 2);
  assert.equal(fake.callsTo("get_featured_stalls_nearby_v1")[0]!.args.p_radius_meters, 25_000);
});

test("the next page leaves out stalls already shown, also on a server without that option", async () => {
  fake.rpc.get_featured_stalls_nearby_v1 = (args) =>
    args.p_exclude_venue_ids
      ? { data: null, error: { message: "no such function", code: "PGRST202" } as never }
      : { data: [row("v1", "d1"), row("v2", "d2")], error: null };
  const result = await featured({ excludeVenueIds: ["v1"], radiusMeters: 12_000 });
  assert.deepEqual(
    result!.venues.map(({ id }) => id),
    ["v2"],
  );
  assert.equal(result!.compatibilityFallbackCapped, true);
  assert.equal(fake.callsTo("get_featured_stalls_nearby_v1").at(-1)!.args.p_radius_meters, 5000);
});

test("a refused featured read gives nothing instead of a wrong list", async () => {
  fake.rpc.get_featured_stalls_nearby_v1 = () => ({ data: null, error: { message: "boom" } });
  const original = console.warn;
  console.warn = () => undefined;
  try {
    assert.equal(await featured({ excludeVenueIds: ["v9"] }), undefined);
    assert.equal(await featured({ lat: 1.3 }), undefined);
  } finally {
    console.warn = original;
  }
});

test("a dietary request shows no pick whose evidence is not bound to its dish and outlet", async () => {
  fake.rpc.get_top_picks_nearby_v1 = () => ({
    data: [row("v1", "unbound"), row("v1", "bound")] as never,
    error: null,
  });
  fake.tables.dishes = () => ({
    data: [
      // Evidence read for another outlet: it must not stand in for this row's own claims.
      {
        id: "unbound",
        venue_id: "elsewhere",
        certification_status: "muis_halal",
        dietary_claims: [],
      },
      {
        id: "bound",
        venue_id: "v1",
        certification_status: "muis_halal",
        certification_scope: "outlet",
        dietary_claims: [
          {
            dish_id: "bound",
            venue_id: "v1",
            requirement: "halal",
            status: "verified",
            source_type: "certification",
            scope: "outlet",
          },
        ],
      },
    ],
    error: null,
  });
  const feed = await service.discovery.listTopPicksNearby!({
    lat: 1.2804,
    lng: 103.8447,
    mealSlot: "lunch",
    dietaryFlags: ["halal"],
    maxPrice: 12,
  });
  assert.deepEqual(
    feed!.results.map(({ dish }) => dish.id),
    ["bound"],
    "a dish the evidence read cannot confirm is left out, not shown with the row's own fields",
  );
});
