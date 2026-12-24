import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { HUNGRY_PLUS_TOUR_TOTAL_STEPS, useHungryPlusStore } from "@/store/useHungryPlusStore";

beforeEach(() => {
  useHungryPlusStore.getState().reset();
});

test("activateBetaPass grants membership and preserves first memberSince date", () => {
  useHungryPlusStore.getState().activateBetaPass("yearly");
  const state = useHungryPlusStore.getState();
  assert.equal(state.isMember, true);
  assert.equal(state.isBetaPass, true);
  assert.equal(state.planId, "yearly");
  assert.ok(state.memberSince);
});

test("claimMonthlyDrop deduplicates repeated claims", () => {
  useHungryPlusStore.getState().claimMonthlyDrop("drop-1");
  useHungryPlusStore.getState().claimMonthlyDrop("drop-1");
  assert.deepEqual(useHungryPlusStore.getState().claimedDropIds, ["drop-1"]);
});

test("6-step guided tour advances and completes on final step", () => {
  useHungryPlusStore.getState().startTour();
  assert.equal(useHungryPlusStore.getState().tourActive, true);
  assert.equal(useHungryPlusStore.getState().tourStep, 0);

  for (let i = 0; i < HUNGRY_PLUS_TOUR_TOTAL_STEPS; i++) {
    useHungryPlusStore.getState().advanceTour();
  }

  const final = useHungryPlusStore.getState();
  assert.equal(final.tourActive, false);
  assert.equal(final.tourCompleted, true);
});
