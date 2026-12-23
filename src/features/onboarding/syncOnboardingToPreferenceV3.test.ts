import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { NEUTRAL_TASTE_PROFILE, NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import { applySignedInProfile } from "@/features/auth/applySignedInProfile";
import {
  dietaryFlagsToAvoidTokens,
  syncOnboardingSignalsToPreferenceV3,
} from "@/features/onboarding/syncOnboardingToPreferenceV3";
import { dishes as MOCK_DISHES, userProfile as MOCK_PROFILE } from "@/lib/services/mock/data";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useProfileStore } from "@/store/useProfileStore";

(globalThis as { __DEV__?: boolean }).__DEV__ = false;

beforeEach(() => {
  usePreferenceV3Store.getState().resetPreferences();
  useOnboardingAnswersStore.getState().reset();
  useProfileStore.setState((state) => ({
    ...state,
    profile: {
      ...MOCK_PROFILE,
      id: "guest-user",
      displayName: "Guest",
      tasteVector: { ...NEUTRAL_TASTE_VECTOR },
      tasteProfile: { ...NEUTRAL_TASTE_PROFILE },
      dietaryPreferences: [],
      maxDishBudget: undefined,
    },
    tasteProfile: { ...NEUTRAL_TASTE_PROFILE },
    provisionalOnboardingMigration: undefined,
  }));
});

test("dietaryFlagsToAvoidTokens maps dietary flags to hard avoid tokens", () => {
  const tokens = dietaryFlagsToAvoidTokens(["pork_free", "beef_free", "halal", "shellfish_free"]);
  assert.ok(tokens.includes("pork"));
  assert.ok(tokens.includes("beef"));
  assert.ok(tokens.includes("lard"));
  assert.ok(tokens.includes("prawn"));
});

test("syncOnboardingSignalsToPreferenceV3 seeds likes, dislikes, and dietary avoids idempotently", () => {
  const dishes = MOCK_DISHES.slice(0, 4);
  const liked = [dishes[0]!.id, dishes[1]!.id];
  const passed = [dishes[2]!.id];

  syncOnboardingSignalsToPreferenceV3({
    dishes,
    likedDishIds: liked,
    passedDishIds: passed,
    dietaryPreferences: ["pork_free"],
  });

  const first = usePreferenceV3Store.getState().state;
  assert.deepEqual(first.likedDishIds, liked);
  assert.ok(first.penalties.dislikedDishIds[passed[0]!]);
  assert.ok(first.penalties.avoidedTokens.pork);
  const firstCount = first.updateCount;

  // Running again with same inputs must not double-count
  syncOnboardingSignalsToPreferenceV3({
    dishes,
    likedDishIds: liked,
    passedDishIds: passed,
    dietaryPreferences: ["pork_free"],
  });
  assert.equal(usePreferenceV3Store.getState().state.updateCount, firstCount);
});

test("applySignedInProfile preserves guest v3 preferences, foodOpenness, and onboarding displayName", async () => {
  const dishes = MOCK_DISHES.slice(0, 3);
  syncOnboardingSignalsToPreferenceV3({
    dishes,
    likedDishIds: [dishes[0]!.id],
    passedDishIds: [dishes[1]!.id],
    dietaryPreferences: ["pork_free"],
  });
  useOnboardingAnswersStore.getState().setDisplayName("Mei Ling");
  useProfileStore.getState().setFoodOpenness("adventurous", "onboarding", {
    changedFromDefault: true,
  });

  const signedInProfile = {
    ...MOCK_PROFILE,
    id: "user-signed-in-1",
    displayName: "Guest",
    tasteVector: { ...NEUTRAL_TASTE_VECTOR },
    tasteProfile: { ...NEUTRAL_TASTE_PROFILE },
  };

  const result = await applySignedInProfile(signedInProfile);
  assert.equal(result.profile.displayName, "Mei Ling");
  assert.equal(result.profile.tasteProfile?.foodOpenness, "adventurous");
  assert.equal(usePreferenceV3Store.getState().ownerUserId, "user-signed-in-1");
  assert.deepEqual(usePreferenceV3Store.getState().state.likedDishIds, [dishes[0]!.id]);
  assert.ok(usePreferenceV3Store.getState().state.penalties.dislikedDishIds[dishes[1]!.id]);
});
