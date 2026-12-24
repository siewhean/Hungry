import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { getTrackedAnalyticsEvents } from "@/lib/analytics";
import { useProfileStore } from "@/store/useProfileStore";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

test("Decide For Me shows distance, Directions and Save, and respects the budget softly", () => {
  const screen = read("src/app/screens/discover/DecideForMeResultScreen.tsx");

  // The deck shows walking time; Directions lives in the match view after a swipe right.
  assert.match(screen, /walkMinutes: decideWalkMinutes\(dish\.distanceMeters\)/);
  assert.match(
    read("src/components/decide/DecideMatchView.tsx"),
    /label=\{decideDirectionsLabel\(selected\.walkMinutes\)\}/,
  );
  assert.match(screen, /trackAnalyticsEvent\("directions_opened"/);
  assert.match(screen, /openTrustedMapsUrl\(directionsUrl\)/);
  assert.match(screen, /toggleFavourite\(dish\)/);
  // Budget logic lives in the candidate helper.
  const candidates = read("src/features/discovery/decideForMeCandidates.ts");
  assert.match(candidates, /withinBudget\.length \? withinBudget : ranked/);
});

test("Decide For Me has no fake cart, leaves by the back arrow, and tracks its funnel", () => {
  const screen = read("src/app/screens/discover/DecideForMeResultScreen.tsx");

  assert.doesNotMatch(screen, /Add to cart|useCartStore|useOrderStore|handleAddToCart/);
  assert.doesNotMatch(screen, /Sparkles/);
  assert.doesNotMatch(screen, /MUST ORDER|Palate Match|WHY THIS DISH/);
  assert.match(screen, /accessibilityLabel="Go back"/);
  assert.doesNotMatch(screen, /Back to Discover/);
  assert.doesNotMatch(screen, /navigate\("SearchHome"\)/);
  // Home does not track the trigger itself, so the screen does unless Discover opened it.
  // The entry surface comes from the route params, not the screen below.
  assert.match(screen, /const entrySurface = route\.params\?\.surface \?\? "direct";/);
  assert.doesNotMatch(screen, /getEntrySurface/);
  assert.match(
    screen,
    /if \(entrySurface === "discover"\) return;[\s\S]*"decide_for_me_triggered"/,
  );
  assert.match(screen, /trackAnalyticsEvent\("decide_for_me_no_match"/);
  assert.match(screen, /trackAnalyticsEvent\("decide_for_me_radius_expanded"/);
  // Guests get the shared sign-in sheet, which finishes the save after sign-in.
  assert.match(screen, /requireAccount\(/);
  assert.match(screen, /saveDishAfterSignIn\(dish\)/);
  assert.doesNotMatch(screen, /navigate\("AuthStack"/);
});

test("taste quiz asks for a usual budget and saves it with dietary preferences", () => {
  const quiz = read("src/app/screens/onboarding/TasteQuizScreen.tsx");

  assert.match(read("src/app/screens/onboarding/DietaryStep.tsx"), /Usual budget per dish/);
  assert.match(quiz, /setMaxDishBudget\(maxDishBudget(, \{ surface(: flowMode)? \})?\)/);
});

test("setMaxDishBudget stores the budget locally and logs it", () => {
  useProfileStore.getState().setMaxDishBudget(12);
  assert.equal(useProfileStore.getState().profile.maxDishBudget, 12);
  const events = getTrackedAnalyticsEvents().filter((e) => e.event === "budget_preference_set");
  assert.equal(events.at(-1)?.properties.max_dish_budget, 12);

  useProfileStore.getState().setMaxDishBudget(undefined);
  assert.equal(useProfileStore.getState().profile.maxDishBudget, undefined);
});
