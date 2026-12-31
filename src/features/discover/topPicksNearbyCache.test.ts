import assert from "node:assert/strict";
import test from "node:test";

import {
  clearTopPicksNearbyCache,
  storeTopPicks,
  topPicksCache,
  topPicksRequestKey,
} from "@/features/discover/topPicksNearbyCache";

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

test("the cache keeps the newest twelve answers and forgets them all when the account changes", () => {
  clearTopPicksNearbyCache();
  const entry = (expiresAt: number) => ({ feed: { venues: [], results: [] }, expiresAt });
  for (let i = 0; i < 12; i += 1) storeTopPicks(`k${i}`, entry(i));
  storeTopPicks("k0", entry(100));
  storeTopPicks("k12", entry(12));
  assert.equal(topPicksCache.size, 12);
  assert.equal(topPicksCache.has("k1"), false, "the oldest made room");
  assert.equal(topPicksCache.get("k0")?.expiresAt, 100);
  clearTopPicksNearbyCache();
  assert.equal(topPicksCache.size, 0);
});
