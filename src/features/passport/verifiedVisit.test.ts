import assert from "node:assert/strict";
import { test } from "node:test";

import { isUsableVisitFix, recordVerifiedVisit } from "@/features/passport/verifiedVisit";

test("visit location fix has age, accuracy and source bounds", () => {
  const now = 1_000_000;
  const fix = { coords: { latitude: 1.34, longitude: 103.71, accuracy: 75 }, timestamp: now };
  assert.equal(isUsableVisitFix(fix, now), true);
  assert.equal(isUsableVisitFix({ ...fix, timestamp: now - 120_001 }, now), false);
  assert.equal(isUsableVisitFix({ ...fix, timestamp: now + 5_001 }, now), false);
  assert.equal(isUsableVisitFix({ ...fix, mocked: true }, now), false);
  assert.equal(
    isUsableVisitFix({ ...fix, coords: { ...fix.coords, accuracy: 75.01 } }, now),
    false,
  );
  assert.equal(
    isUsableVisitFix({ ...fix, coords: { ...fix.coords, latitude: Infinity } }, now),
    false,
  );
});

test("recordVerifiedVisit returns 0 when params are empty or location is unavailable", async () => {
  assert.equal(await recordVerifiedVisit("", "user-1"), 0);
  assert.equal(await recordVerifiedVisit("venue-1", "user-1"), 0);
});
