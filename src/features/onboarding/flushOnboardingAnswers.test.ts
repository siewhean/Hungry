import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { getHungryService } from "@/lib/services/serviceProvider";
import { useOnboardingAnswersStore, type OnboardingBatch } from "@/store/useOnboardingAnswersStore";
import { flushOnboardingAnswers, syncOnboardingBatch } from "./flushOnboardingAnswers";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PLACE_AND_MEAL = { usualAreaIds: ["jurong-west"], mealTimes: { lunch: "12:30" } };

beforeEach(() => useOnboardingAnswersStore.getState().reset());

test("60 taste signals and the profile preferences make one batch", async () => {
  const store = useOnboardingAnswersStore.getState();
  store.toggleUsualArea("jurong-west");
  store.setMealTimes(PLACE_AND_MEAL.mealTimes);
  for (let index = 0; index < 30; index += 1) {
    store.recordSwipe("liked-" + index, true);
    store.recordSwipe("passed-" + index, false);
  }
  const requests: (OnboardingBatch | null)[] = [];
  const sync = async (owner: string, batch: OnboardingBatch | null) => {
    assert.equal(owner, USER_ID);
    requests.push(batch);
    return PLACE_AND_MEAL;
  };
  await Promise.all([
    flushOnboardingAnswers(USER_ID, undefined, sync),
    flushOnboardingAnswers(USER_ID, undefined, sync),
  ]);

  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.liked.length, 30);
  assert.equal(requests[0]?.passed.length, 30);
  assert.deepEqual(requests[0]?.usualAreaIds, PLACE_AND_MEAL.usualAreaIds);
  assert.deepEqual(requests[0]?.mealTimes, PLACE_AND_MEAL.mealTimes);
  assert.equal(useOnboardingAnswersStore.getState().pendingBatch, null);
});

test("retries replay the same batch and retain new draft signals", async () => {
  const store = useOnboardingAnswersStore.getState();
  store.recordSwipe("older", true);
  const reject = async () => {
    throw new Error("offline");
  };
  await flushOnboardingAnswers(USER_ID, undefined, reject);
  const pending = useOnboardingAnswersStore.getState().pendingBatch;
  assert.ok(pending);
  store.recordSwipe("newer", false);
  await flushOnboardingAnswers(USER_ID, undefined, async (_owner, batch) => {
    assert.deepEqual(batch, pending);
    return PLACE_AND_MEAL;
  });
  assert.equal(useOnboardingAnswersStore.getState().pendingBatch, null);
  assert.deepEqual(useOnboardingAnswersStore.getState().passedDishIds, ["newer"]);
});

test("a fresh device restores saved meal times and areas without creating a batch", async () => {
  await flushOnboardingAnswers(USER_ID, undefined, async (_owner, batch) => {
    assert.equal(batch, null);
    return PLACE_AND_MEAL;
  });
  const store = useOnboardingAnswersStore.getState();
  assert.deepEqual(store.usualAreaIds, PLACE_AND_MEAL.usualAreaIds);
  assert.deepEqual(store.mealTimes, PLACE_AND_MEAL.mealTimes);
});

test("pending data for a different account cannot be replayed", async () => {
  useOnboardingAnswersStore.getState().recordSwipe("previous-account", true);
  await flushOnboardingAnswers(USER_ID, undefined, async () => {
    throw new Error("offline");
  });
  assert.ok(useOnboardingAnswersStore.getState().pendingBatch);
  await flushOnboardingAnswers("other-user", undefined, async (_owner, batch) => {
    assert.equal(batch, null);
    return PLACE_AND_MEAL;
  });
});

test("the meal-picks opt-in checks existing phone permission and updates the account", async () => {
  const push = getHungryService().push;
  const original = push.updatePreferences;
  const updates: unknown[] = [];
  push.updatePreferences = async (preferences) => {
    updates.push(preferences);
    return original(preferences);
  };
  try {
    const register = async (options: { askPermission: boolean }) => {
      assert.deepEqual(options, { askPermission: false });
      return true;
    };
    useOnboardingAnswersStore.getState().setWantsMealPicks(true);
    await flushOnboardingAnswers(USER_ID, register, async () => PLACE_AND_MEAL);
    assert.deepEqual(updates, [{ mealtimeSuggestions: true, pushEnabled: true }]);
    assert.equal(useOnboardingAnswersStore.getState().wantsMealPicks, false);
  } finally {
    push.updatePreferences = original;
  }
});

test("flushOnboardingAnswers resets on account switch and handles registerAlerts errors safely", async () => {
  useOnboardingAnswersStore.getState().reset();
  useOnboardingAnswersStore.setState({
    preferencesUserId: "old-user",
    likedDishIds: ["d1"],
    wantsMealPicks: true,
  });
  await flushOnboardingAnswers(
    "new-user",
    async () => {
      throw new Error("push failed");
    },
    async () => PLACE_AND_MEAL,
  );
  assert.equal(useOnboardingAnswersStore.getState().preferencesUserId, "new-user");

  // Also cover registerAlerts error catch when wantsMealPicks is true for the same user.
  useOnboardingAnswersStore.setState({
    preferencesUserId: "new-user",
    wantsMealPicks: true,
  });
  await flushOnboardingAnswers(
    "new-user",
    async () => {
      throw new Error("push failed");
    },
    async () => PLACE_AND_MEAL,
  );

  const mockPrefs = await syncOnboardingBatch(USER_ID, null);
  assert.ok(Array.isArray(mockPrefs.usualAreaIds));

  // Exercise Supabase response validation in syncOnboardingBatch.
  const { getServiceProvider, resetServiceProvider, setServiceProvider } =
    await import("@/lib/services/serviceProvider");
  setServiceProvider({ ...getServiceProvider(), mode: "supabase" });
  try {
    const supaPrefs = await syncOnboardingBatch(USER_ID, null, async () => ({
      usual_areas: ["jurong-west", 123 as unknown as string],
      meal_times: { breakfast: "08:00", lunch: "bad-time" },
    }));
    assert.deepEqual(supaPrefs.usualAreaIds, ["jurong-west"]);
    assert.deepEqual(supaPrefs.mealTimes, { breakfast: "08:00" });

    await assert.rejects(
      () => syncOnboardingBatch(USER_ID, null, async () => null as never),
      /did not return meal and area preferences/,
    );
  } finally {
    resetServiceProvider();
  }

  // Concurrent flush shares inFlight promise; syncBatch error keeps pendingBatch for retry.
  useOnboardingAnswersStore.setState({
    preferencesUserId: "new-user",
    likedDishIds: ["d-err"],
  });
  await Promise.all([
    flushOnboardingAnswers(
      "new-user",
      async () => false,
      async () => {
        throw new Error("sync failed");
      },
    ),
    flushOnboardingAnswers(
      "new-user",
      async () => false,
      async () => {
        throw new Error("sync failed");
      },
    ),
  ]);
  assert.ok(useOnboardingAnswersStore.getState().pendingBatch);
  useOnboardingAnswersStore.getState().reset();
});
