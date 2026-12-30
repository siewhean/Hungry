import assert from "node:assert/strict";
import test from "node:test";

import { ONBOARDING_FLOW } from "./onboardingFlow";
import { SLIDER_FLOW_ROUTES, flowScreenForRoute, nextOnboardingRoute } from "./flowRoutes";

test("with the slider flow off, every step goes where it goes today", () => {
  assert.equal(nextOnboardingRoute("OnboardingWelcome", false), "LocationPermission");
  assert.equal(nextOnboardingRoute("LocationPermission", false), "TasteQuiz");
  assert.equal(nextOnboardingRoute("ManualLocationPicker", false), "TasteQuiz");
  assert.equal(nextOnboardingRoute("TasteQuiz", false), "DietaryPreferences");
  assert.equal(nextOnboardingRoute("DietaryPreferences", false), "FoodOpenness");
  assert.equal(nextOnboardingRoute("FoodOpenness", false), "TasteProfileResult");
});

test("with the slider flow on, each route leads to the next one in the plan", () => {
  SLIDER_FLOW_ROUTES.slice(0, -1).forEach((route, index) => {
    assert.equal(nextOnboardingRoute(route, true), SLIDER_FLOW_ROUTES[index + 1]);
  });
  assert.equal(
    nextOnboardingRoute("OnboardingAuth", true),
    "OnboardingAuth",
    "the account is last",
  );
  assert.equal(nextOnboardingRoute("LocationPermission", true), "OnboardingMealTimes");
  assert.equal(nextOnboardingRoute("ManualLocationPicker", true), "OnboardingMealTimes");
  assert.equal(nextOnboardingRoute("OnboardingAreas", true), "OnboardingMealTimes");
  assert.equal((SLIDER_FLOW_ROUTES as readonly string[]).includes("OnboardingAreas"), false);
});

test("every first-run route has one progress step", () => {
  const screens = SLIDER_FLOW_ROUTES.map(flowScreenForRoute);
  assert.deepEqual(screens, ONBOARDING_FLOW);
});
