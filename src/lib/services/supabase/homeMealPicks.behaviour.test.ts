// Home's feed read joined with the meal picks (get_home_meal_picks), against the real Supabase
// service with a fake client. The picks must never slow down or fail the feed.

import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

type ServiceModule = typeof import("./supabaseService");
let service: ServiceModule["supabaseService"];

before(async () => {
  const { setConfiguredDataSource } = await import("./client");
  setConfiguredDataSource("supabase");
  service = (await import("./supabaseService")).supabaseService;
});

const row = (venue: string, dish: string, name: string, extra: Record<string, unknown> = {}) => ({
  venue_id: venue,
  building_id: "b1",
  venue_name: `Stall ${venue}`,
  distance_meters: 100,
  top_dish_id: dish,
  top_dish_name: name,
  top_dish_price: 5,
  rank_score: 0.6,
  ...extra,
});

beforeEach(() => {
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.tables = { dish_taste_vectors: () => ({ data: [], error: null }) };
  fake.rpc = {
    get_discovery_feed_by_location: () => ({
      data: [row("v1", "kopi", "Iced Kopi"), row("v2", "laksa", "Laksa")],
      error: null,
    }),
    get_venue_closures: () => ({ data: [], error: null }),
  };
});

const readFeed = () =>
  service.discovery.listDiscoveryFeedByLocation({ lat: 1.3376, lng: 103.6965, radiusMeters: 3000 });

test("meal picks lead the feed, add their stalls and are never listed twice", async () => {
  fake.rpc.get_home_meal_picks = () => ({
    data: [
      row("v3", "rice", "Hainanese Chicken Rice", { rank_score: 0.8 }),
      row("v1", "mee", "Wanton Mee", { rank_score: 0.7 }),
      row("v2", "laksa", "Laksa"),
    ],
    error: null,
  });
  const feed = await readFeed();
  assert.deepEqual(
    feed?.results.map(({ dish }) => [dish.id, dish.mealScore, dish.course]),
    [
      ["rice", 0.8, "Main"],
      ["mee", 0.7, "Main"],
      ["laksa", 0.6, "Main"],
      ["kopi", undefined, undefined],
    ],
  );
  assert.deepEqual(
    feed?.venues.map(({ id }) => id),
    ["v1", "v2", "v3"],
  );
  const [call] = fake.callsTo("get_home_meal_picks");
  assert.deepEqual(call.args, {
    p_area_name: null,
    p_lat: 1.3376,
    p_lng: 103.6965,
    p_radius_meters: 3000,
  });
  assert.equal(fake.callsTo("get_home_meal_picks").length, 1);
});

for (const [name, error] of [
  ["a database without the function", { code: "PGRST202", message: "not found" }],
  ["a failed read", { code: "57014", message: "statement timeout" }],
] as const) {
  test(`${name} leaves the feed as it was`, async () => {
    fake.rpc.get_home_meal_picks = () => ({ data: null, error });
    const feed = await readFeed();
    assert.deepEqual(
      feed?.results.map(({ dish }) => dish.id),
      ["kopi", "laksa"],
    );
    assert.equal(
      feed?.results.some(({ dish }) => dish.mealScore !== undefined),
      false,
    );
  });
}

test("a slow read of the picks does not hold Home back", async () => {
  fake.rpc.get_home_meal_picks = () =>
    new Promise((resolve) => setTimeout(() => resolve({ data: [], error: null }), 4000).unref?.());
  const startedAt = Date.now();
  const feed = await readFeed();
  assert.equal(feed?.results.length, 2);
  assert.ok(Date.now() - startedAt < 3500);
});
