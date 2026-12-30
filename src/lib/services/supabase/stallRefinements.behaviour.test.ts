// getStallRefinementsViaRpc maps stall logos, approved photos, and positive ratings cleanly,
// and mapRpcVenue leaves googleRating undefined when null/0 instead of emitting 0.

import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

let getStallRefinementsViaRpc: typeof import("./supabaseRepository").getStallRefinementsViaRpc;
let getVenuesByIdsViaRpc: typeof import("./supabaseRepository").getVenuesByIdsViaRpc;

before(async () => {
  const { setConfiguredDataSource } = await import("./client");
  setConfiguredDataSource("supabase");
  const repo = await import("./supabaseRepository");
  getStallRefinementsViaRpc = repo.getStallRefinementsViaRpc;
  getVenuesByIdsViaRpc = repo.getVenuesByIdsViaRpc;
});

beforeEach(() => {
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.rpc = {};
  fake.tables = {};
});

test("getStallRefinementsViaRpc maps logoUrl, imageUrl, rating, reviewCount, and includesCardMetadata", async () => {
  fake.rpc.get_stall_refinements = () => ({
    data: [
      {
        neighbors: [
          {
            id: "v-1",
            name: "Ah Kow Laksa",
            unit_number: "#01-02",
            logo_url: "https://cdn.example.com/logos/ah-kow.png",
            image_url: "https://cdn.example.com/photos/ah-kow.jpg",
            rating: 4.6,
            review_count: 18,
          },
          {
            id: "v-2",
            name: "Unrated Stall",
            unit_number: "#01-03",
            logo_url: "  ",
            image_url: null,
            rating: 0,
            review_count: 0,
          },
        ],
        start_here: [
          {
            id: "v-3",
            name: "Starter Stall",
            unit_number: "#01-04",
            logo_url: "https://cdn.example.com/logos/starter.png",
            rating: "4.3",
            review_count: "9",
          },
        ],
        sold_out_until: null,
        cleaning_until: null,
      },
    ],
  });

  const result = await getStallRefinementsViaRpc("v-target");
  assert.ok(result);
  assert.equal(result.includesCardMetadata, true);
  assert.deepEqual(result.neighbors, [
    {
      id: "v-1",
      name: "Ah Kow Laksa",
      unitNumber: "#01-02",
      logoUrl: "https://cdn.example.com/logos/ah-kow.png",
      imageUrl: "https://cdn.example.com/photos/ah-kow.jpg",
      rating: 4.6,
      reviewCount: 18,
    },
    {
      id: "v-2",
      name: "Unrated Stall",
      unitNumber: "#01-03",
      logoUrl: undefined,
      imageUrl: undefined,
    },
  ]);
  assert.deepEqual(result.startHere, [
    {
      id: "v-3",
      name: "Starter Stall",
      unitNumber: "#01-04",
      logoUrl: "https://cdn.example.com/logos/starter.png",
      imageUrl: undefined,
      rating: 4.3,
      reviewCount: 9,
    },
  ]);
});

test("getStallRefinementsViaRpc marks legacy payloads without logo/rating keys as needing fallback metadata", async () => {
  fake.rpc.get_stall_refinements = () => ({
    data: [
      {
        neighbors: [{ id: "v-1", name: "Old Neighbor", unit_number: "#01-02" }],
        start_here: [],
      },
    ],
  });

  const result = await getStallRefinementsViaRpc("v-target");
  assert.ok(result);
  assert.equal(result.includesCardMetadata, false);
  assert.equal(result.neighbors[0]?.rating, undefined);
  assert.equal(result.neighbors[0]?.logoUrl, undefined);
});

test("getVenuesByIdsViaRpc omits googleRating when google_rating is null or zero", async () => {
  fake.rpc.get_venue_summaries = () => ({
    data: [
      {
        venue_id: "v-null",
        building_id: "b-1",
        name: "No Rating Stall",
        unit_number: "#01-01",
        floor: "1",
        is_open: true,
        operating_hours: "Daily 9am-9pm",
        google_rating: null,
        google_review_count: null,
      },
      {
        venue_id: "v-rated",
        building_id: "b-1",
        name: "Rated Stall",
        unit_number: "#01-02",
        floor: "1",
        is_open: true,
        operating_hours: "Daily 9am-9pm",
        logo_url: "https://cdn.example.com/logos/rated.png",
        google_rating: 4.5,
        google_review_count: 42,
      },
    ],
  });

  const venues = await getVenuesByIdsViaRpc(["v-null", "v-rated"]);
  assert.ok(venues);
  assert.equal(venues[0]?.googleRating, undefined);
  assert.equal(venues[0]?.googleReviewCount, undefined);
  assert.equal(venues[1]?.googleRating, 4.5);
  assert.equal(venues[1]?.googleReviewCount, 42);
  assert.equal(venues[1]?.logoUrl, "https://cdn.example.com/logos/rated.png");
});
