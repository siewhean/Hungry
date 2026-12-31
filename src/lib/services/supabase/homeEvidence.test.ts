import assert from "node:assert/strict";
import test from "node:test";
import { installFakeSupabase } from "@/test/supabase/appClient";
import { mapEvidenceProjectionFields } from "./homeEvidence";

const { fake } = installFakeSupabase();

test("Featured v1 reads evidence only for restricted diners and binds it to dish and outlet", async () => {
  const { listFeaturedStallsNearbyViaRpc } = await import("./supabaseRepository");
  const { dishes } = await import("@/lib/services/mock/data");
  const { hasVerifiedDietaryEvidence } = await import("@/features/discover/dietaryEvidence");
  const menu = dishes.filter((d) =>
    [
      "dish-japanese-curry",
      "dish-laksa",
      "dish-kaya-toast",
      "dish-pandan-cake",
      "dish-mala-xiang-guo",
    ].includes(d.id),
  );
  const venue = menu[0]!.venueId;
  const request = { lat: 1.33, lng: 103.7 };
  fake.rpc.get_featured_stalls_nearby_v1 = () => ({
    data: menu.map((d) => ({
      dish_id: d.id,
      dish_name: d.name,
      venue_id: venue,
      venue_name: d.venueName,
      dietary_flags: ["vegetarian"],
      image_url: d.imageUrl,
    })),
    error: null,
  });
  await listFeaturedStallsNearbyViaRpc(request);
  assert.equal(fake.queries.length, 0);
  const restricted = { ...request, dietaryFlags: ["vegetarian" as const] };
  fake.tables.dishes = () => ({
    data: menu.map((d, i) => ({
      id: d.id,
      venue_id: i === 1 ? "other" : venue,
      dietary_claims: [
        {
          dish_id: i === 2 ? "other" : d.id,
          venue_id: i === 3 ? "other" : venue,
          requirement: "vegetarian",
          status: "verified",
          source_type: i === 4 ? "manual_review" : "merchant_declaration",
          reviewed_by: i === 4 ? "reviewer" : null,
          source_reference: "test-menu",
          verified_at: "2020-01-01T00:00:00Z",
          scope: "dish",
        },
      ],
    })),
    error: null,
  });
  const result = await listFeaturedStallsNearbyViaRpc(restricted);
  assert.equal(fake.queries.length, 1);
  assert.match(JSON.stringify(fake.queries), /dish_dietary_claims/);
  assert.match(JSON.stringify(fake.queries), /reviewed_by/);
  assert.match(JSON.stringify(fake.queries), /description/);
  const mapped = result?.dishesByVenueId[venue] ?? [];
  assert.equal(mapped.length, 4);
  assert.deepEqual(
    mapped.filter((d) => hasVerifiedDietaryEvidence(d, ["vegetarian"])).map((d) => d.id),
    [menu[0]!.id, menu[4]!.id],
  );
  fake.tables.dishes = () => ({ data: [], error: null });
  const rejected = await listFeaturedStallsNearbyViaRpc(restricted);
  assert.deepEqual(rejected?.venues, []);
  assert.deepEqual(rejected?.rawVenueIds, [venue]);
  fake.tables.dishes = () => ({ data: null, error: { message: "offline" } });
  assert.equal(await listFeaturedStallsNearbyViaRpc(restricted), undefined);
});

test("missing allergen and cross-contact evidence stays unknown", () => {
  assert.equal(mapEvidenceProjectionFields({ allergens: null }).allergens, undefined);
  assert.deepEqual(mapEvidenceProjectionFields({ allergens: [] }).allergens, []);
  assert.equal(
    mapEvidenceProjectionFields({ possible_cross_contact: null }).possibleCrossContact,
    undefined,
  );
});

test("evidence for more than sixty dishes is read in batches and joined back to every dish", async () => {
  const { listFeaturedStallsNearbyViaRpc } = await import("./supabaseRepository");
  const ids = Array.from({ length: 130 }, (_, i) => `batch-dish-${i}`);
  fake.rpc.get_featured_stalls_nearby_v1 = () => ({
    data: ids.map((id) => ({
      dish_id: id,
      dish_name: "Laksa",
      venue_id: "batch-venue",
      venue_name: "Batch stall",
      dietary_flags: ["vegetarian"],
    })),
    error: null,
  });
  fake.tables.dishes = () => ({
    data: ids.map((id) => ({ id, venue_id: "batch-venue", description: `about ${id}` })),
    error: null,
  });
  const before = fake.queries.length;
  const result = await listFeaturedStallsNearbyViaRpc({
    lat: 1.34,
    lng: 103.7,
    dietaryFlags: ["vegetarian"],
  });
  assert.equal(fake.queries.length - before, 3);
  const asked = JSON.stringify(fake.queries.slice(before));
  assert.ok(ids.every((id) => asked.includes(`"${id}"`)));
  assert.equal(result?.dishesByVenueId["batch-venue"]?.length, 130);
});
