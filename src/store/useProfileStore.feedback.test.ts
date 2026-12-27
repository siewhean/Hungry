import assert from "node:assert/strict";
import test from "node:test";

import { dataRepositoryMock } from "@/lib/services/mock/repositories";
import {
  getDataRepository,
  resetServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { HungryService } from "@/lib/services/types";
import { useFeedFeedbackStore } from "./useFeedFeedbackStore";
import { useProfileStore } from "./useProfileStore";
import { useSessionStore } from "./useSessionStore";

test("toggleFavourite updates taste vector and recommendation signals", () => {
  const repository = getDataRepository();
  const dish = repository
    .listPopularNearby()
    .find(
      (candidate) => !useProfileStore.getState().profile.favouriteDishIds.includes(candidate.id),
    );

  assert.ok(dish, "Expected at least one candidate dish for favourite toggling");

  useProfileStore.getState().clearProfile();
  useProfileStore.getState().syncProfile(true);
  useSessionStore.setState((state) => ({ ...state, isAuthenticated: true }));

  const before = useProfileStore.getState().profile;
  useProfileStore.getState().toggleFavourite(dish);
  const after = useProfileStore.getState().profile;

  assert.notDeepEqual(after.tasteVector, before.tasteVector);
  assert.equal(
    after.recommendationSignals?.signalCount,
    (before.recommendationSignals?.signalCount ?? 0) + 1,
  );
});

test("recordReviewEntry applies rating feedback and increments confidence signals", () => {
  const repository = getDataRepository();
  const dish = repository.listPopularNearby()[0];

  assert.ok(dish, "Expected a dish for review-entry signal test");

  useProfileStore.getState().clearProfile();
  useProfileStore.getState().syncProfile(true);

  const before = useProfileStore.getState().profile;
  useProfileStore.getState().recordReviewEntry(dish.id, {
    rating: 5,
    text: "Excellent",
    tags: ["Fragrant"],
  });
  const after = useProfileStore.getState().profile;

  assert.notDeepEqual(after.tasteVector, before.tasteVector);
  assert.equal(
    after.recommendationSignals?.signalCount,
    (before.recommendationSignals?.signalCount ?? 0) + 1,
  );
});

test("recordTasteInteraction applies search and result-click signals", () => {
  const repository = getDataRepository();
  const dish = repository.listPopularNearby()[0];

  assert.ok(dish, "Expected a dish for taste interaction test");

  useProfileStore.getState().clearProfile();
  useProfileStore.getState().syncProfile(true);

  const before = useProfileStore.getState().profile;
  const searchEvent = useProfileStore.getState().recordTasteInteraction({
    type: "search_query",
    surface: "search",
    query: dish.name,
  });
  const afterSearch = useProfileStore.getState().profile;
  const clickEvent = useProfileStore.getState().recordTasteInteraction({
    type: "dish_result_click",
    surface: "search",
    dish,
    query: dish.name,
    buttonId: "search_result",
  });
  const afterClick = useProfileStore.getState().profile;

  assert.equal(searchEvent?.applied, true);
  assert.equal(clickEvent?.applied, true);
  assert.notDeepEqual(afterSearch.tasteVector, before.tasteVector);
  assert.notDeepEqual(afterClick.tasteVector, afterSearch.tasteVector);
  assert.equal(
    afterClick.recommendationSignals?.signalCount,
    (before.recommendationSignals?.signalCount ?? 0) + 2,
  );
});

test("recordTasteInteraction caps repeated low-value clicks", () => {
  const repository = getDataRepository();
  const dish = repository.listPopularNearby()[0];

  assert.ok(dish, "Expected a dish for repeated-click cap test");

  useProfileStore.getState().clearProfile();
  useProfileStore.getState().syncProfile(true);

  const before = useProfileStore.getState().profile;
  for (let index = 0; index < 4; index += 1) {
    useProfileStore.getState().recordTasteInteraction({
      type: "food_button_click",
      surface: "home",
      dish,
      buttonId: "view_stall",
    });
  }

  const after = useProfileStore.getState().profile;
  const recentEvents = useProfileStore
    .getState()
    .tasteInteractionEvents.filter((event) => event.buttonId === "view_stall")
    .slice(0, 4);

  assert.deepEqual(
    recentEvents.map((event) => event.applied),
    [false, true, true, true],
  );
  assert.equal(recentEvents[0]?.reason, "capped");
  assert.deepEqual(recentEvents[0]?.userVectorBefore, recentEvents[0]?.userVectorAfter);
  assert.equal(
    after.recommendationSignals?.signalCount,
    (before.recommendationSignals?.signalCount ?? 0) + 3,
  );
});

test("signed-out Supabase onboarding taste and dietary choices stay local until auth", async () => {
  let profileSyncCalls = 0;
  const supabaseProfileService = {
    profile: {
      updateProfile: async () => {
        profileSyncCalls += 1;
        throw new Error("signed-out profile update should not sync");
      },
      updateTasteVector: async () => {
        profileSyncCalls += 1;
        throw new Error("signed-out taste vector should not sync");
      },
      updateTasteProfile: async () => {
        profileSyncCalls += 1;
        throw new Error("signed-out taste profile should not sync");
      },
      updateDietaryPreferences: async () => {
        profileSyncCalls += 1;
        throw new Error("signed-out dietary preferences should not sync");
      },
    },
  } as unknown as HungryService;

  setServiceProvider({
    mode: "supabase",
    repository: dataRepositoryMock,
    service: supabaseProfileService,
    similarityScore: () => 1,
  });

  try {
    useSessionStore.setState((state) => ({
      ...state,
      isAuthenticated: false,
      authenticatedUserId: null,
    }));
    useProfileStore.getState().clearProfile();
    const tasteVector = { sweet: 7, spicy: 6, sour: 4, salty: 6, rich: 8, aromatic: 7 };

    useProfileStore.getState().setTasteVector(tasteVector);
    useProfileStore.getState().setDietaryPreferences(["halal"]);
    await Promise.resolve();

    const profile = useProfileStore.getState().profile;
    assert.equal(profileSyncCalls, 0);
    assert.deepEqual(profile.tasteVector, tasteVector);
    assert.deepEqual(profile.dietaryPreferences, ["halal"]);
    assert.equal(profile.recommendationSignals?.signalCount, 1);
  } finally {
    resetServiceProvider();
  }
});

test("setFoodOpenness sets openness and the matching neophiliaIndex", () => {
  useProfileStore.getState().clearProfile();
  useProfileStore.getState().setFoodOpenness("adventurous", "onboarding");
  const { profile, tasteProfile } = useProfileStore.getState();
  assert.equal(profile.tasteProfile?.foodOpenness, "adventurous");
  assert.equal(profile.tasteProfile?.neophiliaIndex, 8);
  assert.equal(tasteProfile.foodOpenness, "adventurous");
});

test("Not for me hides the dish in local food history for 30 days", () => {
  const dish = getDataRepository().listPopularNearby()[0];
  assert.ok(dish);
  useProfileStore.getState().clearProfile();
  useProfileStore.getState().recordTasteInteraction({ type: "dismissed", surface: "decide", dish });
  const row = useProfileStore.getState().foodHistory.find((item) => item.dishId === dish.id);
  assert.ok(row?.dismissedUntil);
  assert.ok(Date.parse(row.dismissedUntil) > Date.now() + 29 * 24 * 60 * 60 * 1000);
  assert.equal(row.evidence, -4);
});

test("saving food openness after the quiz sends the quiz vector, not a stale neutral one", async () => {
  const userId = "22222222-2222-4222-8222-222222222222";
  const sentVectors: unknown[] = [];
  const supabaseProfileService = {
    profile: {
      updateTasteVector: async () => undefined,
      updateTasteProfile: async (tasteProfile: { vector: unknown }) => {
        sentVectors.push(tasteProfile.vector);
      },
    },
  } as unknown as HungryService;
  setServiceProvider({
    mode: "supabase",
    repository: dataRepositoryMock,
    service: supabaseProfileService,
    similarityScore: () => 1,
  });

  try {
    useProfileStore.getState().clearProfile();
    useProfileStore.setState((state) => ({ profile: { ...state.profile, id: userId } }));
    useSessionStore.setState((state) => ({
      ...state,
      isAuthenticated: true,
      authenticatedUserId: userId,
    }));
    const tasteVector = { sweet: 8, spicy: 9, sour: 3, salty: 6, rich: 7, aromatic: 8 };

    useProfileStore.getState().setTasteVector(tasteVector);
    assert.deepEqual(useProfileStore.getState().profile.tasteProfile?.vector, tasteVector);
    useProfileStore.getState().setFoodOpenness("mix", "onboarding");
    await Promise.resolve();

    assert.deepEqual(sentVectors, [tasteVector]);
    assert.deepEqual(useProfileStore.getState().profile.tasteVector, tasteVector);
  } finally {
    useSessionStore.setState((state) => ({
      ...state,
      isAuthenticated: false,
      authenticatedUserId: null,
    }));
    resetServiceProvider();
  }
});

test("opening, saving and hiding a dish are kept as this visit's actions", () => {
  const dish = getDataRepository().listPopularNearby()[0];
  assert.ok(dish, "Expected a dish for the session action test");

  useProfileStore.getState().clearProfile();
  useProfileStore.getState().syncProfile(true);
  useFeedFeedbackStore.getState()._reset();

  const { recordTasteInteraction } = useProfileStore.getState();
  recordTasteInteraction({ type: "dish_result_click", surface: "discover", dish, dishId: dish.id });
  recordTasteInteraction({ type: "saved", surface: "dish_detail", dish, dishId: dish.id });
  recordTasteInteraction({ type: "dismissed", surface: "discover", dish, dishId: dish.id });
  recordTasteInteraction({ type: "search_query", surface: "search", query: "laksa" });

  assert.deepEqual(
    useFeedFeedbackStore.getState().sessionActions.map((action) => [action.dishId, action.kind]),
    [
      [dish.id, "open"],
      [dish.id, "save"],
      [dish.id, "hide"],
    ],
  );
});

test("hiding a dish from Home keeps it hidden for 30 days in the food history", () => {
  const dish = getDataRepository().listPopularNearby()[0];
  assert.ok(dish, "Expected a dish for the hide test");

  useProfileStore.getState().clearProfile();
  useProfileStore.getState().syncProfile(true);
  useProfileStore.getState().recordTasteInteraction({
    type: "dismissed",
    surface: "discover",
    dish,
    dishId: dish.id,
    buttonId: "home_not_for_me",
  });

  const row = useProfileStore.getState().foodHistory.find((item) => item.dishId === dish.id);
  assert.ok(row?.dismissedUntil, "a dismissed dish carries a dismissal end date");
  const days = (Date.parse(row.dismissedUntil) - Date.now()) / 86_400_000;
  assert.ok(days > 29 && days <= 30, `dismissed for ${days} days`);
});

test("setTasteVector says whether the account saved it, and puts the old palate back when it did not", async () => {
  const userId = "taste-save-user";
  let canSave = false;
  setServiceProvider({
    mode: "supabase",
    repository: dataRepositoryMock,
    service: {
      profile: {
        updateTasteVector: async () => {
          if (!canSave) throw new Error("offline");
        },
      },
    } as unknown as HungryService,
    similarityScore: () => 1,
  });
  const originalConsoleError = console.error;
  console.error = () => undefined;
  try {
    useProfileStore.getState().clearProfile();
    useProfileStore.setState((state) => ({ profile: { ...state.profile, id: userId } }));
    useSessionStore.setState({ isAuthenticated: true, authenticatedUserId: userId });
    const before = useProfileStore.getState().profile.tasteVector;
    const next = { sweet: 8, spicy: 9, sour: 3, salty: 6, rich: 7, aromatic: 8 };

    assert.equal(await useProfileStore.getState().setTasteVector(next), false);
    assert.deepEqual(useProfileStore.getState().profile.tasteVector, before);
    canSave = true;
    assert.equal(await useProfileStore.getState().setTasteVector(next), true);
    assert.deepEqual(useProfileStore.getState().profile.tasteVector, next);
  } finally {
    console.error = originalConsoleError;
    useSessionStore.setState({ isAuthenticated: false, authenticatedUserId: null });
    resetServiceProvider();
  }
});
