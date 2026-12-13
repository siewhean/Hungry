import assert from "node:assert/strict";
import test from "node:test";

import { REVIEW_NEARBY_RADIUS_METERS, needsTriedConfirmation } from "./reviewEntryGate";

const stall = { latitude: 1.3404, longitude: 103.7066 };
const atStall = { permission: "granted" as const, currentLocation: stall };
const farAway = {
  permission: "granted" as const,
  currentLocation: { latitude: 1.3521, longitude: 103.8198 },
};
const base = { isTried: false, hasReviewed: false, stallPoint: stall };

test("at the stall: the review opens without asking", () => {
  assert.equal(needsTriedConfirmation({ ...base, location: atStall }), false);
});

test("a few steps away still counts as at the stall", () => {
  const near = {
    permission: "granted" as const,
    currentLocation: { latitude: stall.latitude + 0.001, longitude: stall.longitude },
  };
  assert.equal(needsTriedConfirmation({ ...base, location: near }), false);
  assert.ok(REVIEW_NEARBY_RADIUS_METERS >= 100);
});

test("away from the stall: asks first", () => {
  assert.equal(needsTriedConfirmation({ ...base, location: farAway }), true);
});

test("no location permission counts as away", () => {
  assert.equal(
    needsTriedConfirmation({ ...base, location: { ...farAway, permission: "denied" } }),
    true,
  );
});

test("a picked area is measured like a position", () => {
  assert.equal(
    needsTriedConfirmation({
      ...base,
      location: { ...farAway, permission: "denied", manualCoordinate: stall },
    }),
    false,
  );
});

test("a dish already tried or reviewed never asks", () => {
  assert.equal(needsTriedConfirmation({ ...base, isTried: true, location: farAway }), false);
  assert.equal(needsTriedConfirmation({ ...base, hasReviewed: true, location: farAway }), false);
});

test("a stall without a pin never asks", () => {
  assert.equal(
    needsTriedConfirmation({ ...base, stallPoint: undefined, location: farAway }),
    false,
  );
});
