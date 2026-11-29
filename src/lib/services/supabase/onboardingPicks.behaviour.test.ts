import assert from "node:assert/strict";
import test from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { auth, fake } = installFakeSupabase();
const route = "get_onboarding_zone_dishes";
const row = {
  id: "zone-dish",
  name: "Zone dish",
  venue_id: "zone-stall",
  venue_name: "Zone stall",
  building_id: "zone-place",
  image_url: "https://example.sg/dish.jpg",
  dietary_flags: ["vegetarian"],
  price: 4.5,
  latitude: 1.34,
  longitude: 103.7,
  spicy: 3,
};

test("signed-out onboarding reads the bounded zone RPC and only displays usable photos", async () => {
  auth.userId = null;
  const { getOnboardingZoneDishes } = await import("./onboardingPicks");
  fake.rpc[route] = () => ({
    data: [
      row,
      { ...row, id: "broken-image", image_url: "not-a-url" },
      { ...row, id: "missing-image", image_url: false },
      null,
    ],
    error: null,
  });
  const dishes = await getOnboardingZoneDishes();
  assert.equal(dishes.length, 1);
  assert.equal(dishes[0]?.id, row.id);
  assert.deepEqual(dishes[0]?.gallery, [row.image_url]);
  assert.deepEqual(dishes[0]?.dietaryFlags, ["vegetarian"]);
  assert.deepEqual(dishes[0]?.venuePin, { latitude: 1.34, longitude: 103.7 });
  assert.equal(dishes[0]?.tasteVector.spicy, 3);
  assert.equal(fake.callsTo(route).length, 1);
  assert.deepEqual(auth.calls, []);
});

test("a failed zone read rejects so onboarding can show the retry state", async () => {
  const { getOnboardingZoneDishes } = await import("./onboardingPicks");
  fake.rpc[route] = () => ({ data: null, error: { message: "Offline" } });
  await assert.rejects(getOnboardingZoneDishes(), (error) => {
    assert.deepEqual(error, { message: "Offline" });
    return true;
  });
});
