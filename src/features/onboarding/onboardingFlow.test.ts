import assert from "node:assert/strict";
import test from "node:test";

import { TASTE_SLIDER_ORDER } from "./tasteSliderStops";
import {
  ONBOARDING_FLOW,
  ONBOARDING_FLOW_LENGTH,
  flowPosition,
  flowProgressFraction,
  tasteFlowScreen,
  tasteFlowScreenAt,
} from "./onboardingFlow";

test("the flow has 14 screens, starts at the splash and ends at the account", () => {
  assert.equal(ONBOARDING_FLOW_LENGTH, 14);
  assert.equal(ONBOARDING_FLOW[0], "splash");
  assert.equal(ONBOARDING_FLOW.at(-1), "account");
  assert.equal(new Set(ONBOARDING_FLOW).size, 14);
  assert.equal((ONBOARDING_FLOW as readonly string[]).includes("areas"), false);
});

test("the retired sliders keep their original order outside first run", () => {
  TASTE_SLIDER_ORDER.forEach((key, offset) => {
    assert.equal(flowPosition(tasteFlowScreen(key)).current, 7 + offset);
    assert.equal(tasteFlowScreenAt(offset), tasteFlowScreen(key));
  });
  assert.equal(tasteFlowScreenAt(-4), "taste-spicy");
  assert.equal(tasteFlowScreenAt(99), "taste-aromatic");
});

test("swipe, loading, results, meal picks and the account come in the decided order", () => {
  const tail = ONBOARDING_FLOW.slice(-5);
  assert.deepEqual(tail, ["swipe", "loading", "results", "meal-picks", "account"].slice(-5));
});

test("progress is the place in the flow, from 1 of 14 up to a full bar", () => {
  assert.deepEqual(flowPosition("splash"), { current: 1, total: 14 });
  assert.deepEqual(flowPosition("meal-times"), { current: 4, total: 14 });
  assert.deepEqual(flowPosition("dietary"), { current: 6, total: 14 });
  assert.deepEqual(flowPosition("areas"), { current: 4, total: 22 });
  assert.equal(flowProgressFraction("account"), 1);
  assert.ok(flowProgressFraction("name") < flowProgressFraction("location"));
});
