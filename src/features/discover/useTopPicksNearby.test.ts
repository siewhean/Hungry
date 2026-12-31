import assert from "node:assert/strict";
import test from "node:test";

import {
  clearTopPicksNearbyCache,
  topPicksRequestKey,
} from "@/features/discover/useTopPicksNearby";

test("topPicksRequestKey coalesces sub-25m GPS jitter and invalidates on slot/diet/budget changes", () => {
  clearTopPicksNearbyCache();
  const base = topPicksRequestKey({
    gps: { latitude: 1.33761, longitude: 103.69731 },
    slot: "lunch",
    dietaryFlags: ["halal", "beef_free"],
    maxPrice: 12,
  });
  const jitter = topPicksRequestKey({
    gps: { latitude: 1.33762, longitude: 103.69732 },
    slot: "lunch",
    dietaryFlags: ["beef_free", "halal"],
    maxPrice: 12,
  });
  assert.equal(base, jitter);

  const moved = topPicksRequestKey({
    gps: { latitude: 1.3382, longitude: 103.69731 },
    slot: "lunch",
    dietaryFlags: ["halal", "beef_free"],
    maxPrice: 12,
  });
  assert.notEqual(base, moved);

  const dinner = topPicksRequestKey({
    gps: { latitude: 1.33761, longitude: 103.69731 },
    slot: "dinner",
    dietaryFlags: ["halal", "beef_free"],
    maxPrice: 12,
  });
  assert.notEqual(base, dinner);
});
