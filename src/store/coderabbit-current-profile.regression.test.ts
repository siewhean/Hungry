import assert from "node:assert/strict";
import test from "node:test";
import { dishes, userProfile } from "@/lib/services/mock/data";
import { dataRepositoryMock } from "@/lib/services/mock/repositories";
import {
  resetServiceProvider,
  setMockServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { setConfiguredDataSource } from "@/lib/services/supabase/client";
import type { HungryService } from "@/lib/services/types";
import { useProfileStore } from "./useProfileStore";
import { useSessionStore } from "./useSessionStore";
import { useUIStore } from "./useUIStore";

const userId = "11111111-1111-4111-8111-111111111111";
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function install(profile: Partial<HungryService["profile"]>) {
  setConfiguredDataSource("supabase");
  setServiceProvider({
    mode: "supabase",
    repository: dataRepositoryMock,
    similarityScore: () => 1,
    service: {
      profile,
      recommendations: {
        recordExplicitFeedback: async () => ({
          tasteVector: userProfile.tasteVector,
          applied: true,
        }),
        getFoodHistory: async () => [],
      },
    } as unknown as HungryService,
  });
  useSessionStore.setState({
    isAuthenticated: true,
    authenticatedUserId: userId,
    authDataSource: "supabase",
  });
  useProfileStore.setState({
    profile: {
      ...userProfile,
      id: userId,
      favouriteDishIds: [],
      stats: { ...userProfile.stats, favouritesCount: 0 },
    },
    tasteInteractionEvents: [],
  });
}
const quiet = async (action: () => Promise<void>) => {
  const error = console.error;
  console.error = () => undefined;
  try {
    await action();
  } finally {
    console.error = error;
  }
};
test.afterEach(() => {
  resetServiceProvider();
  setConfiguredDataSource("mock");
  useSessionStore.setState({
    isAuthenticated: false,
    authenticatedUserId: null,
    hasCompletedOnboarding: false,
    onboardingCompletionPending: false,
  });
  useUIStore.setState({ allowSearchHistory: true });
});

test("CR-S04 guest pending completion carries across auth callbacks, previous account completion does not", () => {
  setMockServiceProvider();
  setConfiguredDataSource("mock");
  useSessionStore.setState({
    isAuthenticated: false,
    authenticatedUserId: null,
    hasCompletedOnboarding: false,
    onboardingCompletionPending: false,
  });
  useSessionStore.getState().completeOnboarding();
  useSessionStore.getState().applyAuthStateFromSession({
    isAuthenticated: true,
    userId: userProfile.id,
    completedOnboarding: false,
  });
  useSessionStore.getState().completeAuth({ completedOnboarding: false, trackSignInEvent: false });
  assert.equal(useSessionStore.getState().hasCompletedOnboarding, true);
  assert.equal(useSessionStore.getState().onboardingCompletionPending, false);
  useSessionStore.getState().signOut();
  assert.equal(useSessionStore.getState().hasCompletedOnboarding, true);
  useSessionStore.getState().applyAuthStateFromSession({
    isAuthenticated: true,
    userId: "next-account",
    completedOnboarding: false,
  });
  assert.equal(useSessionStore.getState().hasCompletedOnboarding, false);
});

test("CR-S04 interactive auth also rejects a signed-out account's routing flag", () => {
  setMockServiceProvider();
  setConfiguredDataSource("mock");
  useSessionStore.setState({
    isAuthenticated: false,
    authenticatedUserId: null,
    hasCompletedOnboarding: true,
    onboardingCompletionPending: false,
  });
  useProfileStore.setState({ profile: userProfile });
  useSessionStore.getState().completeAuth({ completedOnboarding: false, trackSignInEvent: false });
  assert.equal(useSessionStore.getState().hasCompletedOnboarding, false);
});

for (const setter of [
  "updateProfile",
  "setTasteVector",
  "setTasteProfile",
  "setDietaryPreferences",
] as const) {
  test(`CR-S06 ${setter} rejection rolls back owned fields but preserves independent budget`, async () =>
    quiet(async () => {
      const failure = deferred<never>();
      install({
        updateProfile: () => failure.promise,
        updateTasteVector: () => failure.promise,
        updateTasteProfile: () => failure.promise,
        updateDietaryPreferences: () => failure.promise,
        updateMaxDishBudget: async () => undefined,
      });
      const before = useProfileStore.getState();
      if (setter === "updateProfile")
        useProfileStore.getState().updateProfile({ displayName: "Rejected" });
      else if (setter === "setTasteVector")
        useProfileStore.getState().setTasteVector(dishes[0].tasteVector);
      else if (setter === "setTasteProfile")
        useProfileStore
          .getState()
          .setTasteProfile({ ...before.tasteProfile, vector: dishes[0].tasteVector });
      else useProfileStore.getState().setDietaryPreferences(["halal"]);
      useProfileStore.getState().setMaxDishBudget(17);
      failure.reject(new Error("rejected write"));
      await tick();
      const state = useProfileStore.getState();
      assert.equal(state.profile.displayName, before.profile.displayName);
      assert.deepEqual(state.profile.tasteVector, before.profile.tasteVector);
      assert.deepEqual(state.profile.dietaryPreferences, before.profile.dietaryPreferences);
      assert.equal(state.profile.maxDishBudget, 17);
    }));
}

test("CR-S06 favourite failure restores taste/events as well as membership without erasing budget", async () =>
  quiet(async () => {
    const failure = deferred<boolean>();
    install({ setFavourite: () => failure.promise, updateMaxDishBudget: async () => undefined });
    const before = useProfileStore.getState();
    const save = useProfileStore.getState().toggleFavourite(dishes[0]);
    useProfileStore.getState().setMaxDishBudget(11);
    failure.reject(new Error("rejected save"));
    assert.equal((await save).status, "failed");
    const after = useProfileStore.getState();
    assert.deepEqual(after.profile.favouriteDishIds, []);
    assert.equal(after.profile.stats.favouritesCount, 0);
    assert.deepEqual(after.profile.tasteVector, before.profile.tasteVector);
    assert.deepEqual(after.tasteInteractionEvents, before.tasteInteractionEvents);
    assert.equal(after.profile.maxDishBudget, 11);
  }));

test("CR-S06 older rejection cannot undo a newer successful same-value field write", async () =>
  quiet(async () => {
    const first = deferred<never>();
    let count = 0;
    install({
      updateProfile: async () => {
        if (++count === 1) return first.promise;
        return useProfileStore.getState().profile;
      },
    });
    useProfileStore.getState().updateProfile({ displayName: "Kept" });
    useProfileStore.getState().updateProfile({ displayName: "Kept" });
    first.reject(new Error("older rejection"));
    await tick();
    assert.equal(useProfileStore.getState().profile.displayName, "Kept");
  }));

for (const initiallySaved of [false, true]) {
  test(`CR-S08 late read cannot undo confirmed ${initiallySaved ? "removal" : "save"}`, async () => {
    const read = deferred<string[]>();
    install({
      getFavouriteDishIds: () => read.promise,
      setFavourite: async (_id, desired) => desired,
    });
    useProfileStore.setState((state) => ({
      profile: { ...state.profile, favouriteDishIds: initiallySaved ? [dishes[0].id] : [] },
    }));
    useProfileStore.getState().syncProfile(true, userId);
    await useProfileStore.getState().toggleFavourite(dishes[0]);
    read.resolve(initiallySaved ? [dishes[0].id] : []);
    await tick();
    assert.deepEqual(
      useProfileStore.getState().profile.favouriteDishIds,
      initiallySaved ? [] : [dishes[0].id],
    );
    assert.equal(useProfileStore.getState().profile.stats.favouritesCount, initiallySaved ? 0 : 1);
  });
}

test("CR-S08 bulk save also invalidates a read started during its pending write", async () => {
  const read = deferred<string[]>();
  const write = deferred<void>();
  install({ getFavouriteDishIds: () => read.promise, addFavourites: () => write.promise });
  const save = useProfileStore.getState().addFavourites([dishes[0]]);
  useProfileStore.getState().syncProfile(true, userId);
  write.resolve();
  assert.deepEqual(await save, []);
  read.resolve([]);
  await tick();
  assert.deepEqual(useProfileStore.getState().profile.favouriteDishIds, [dishes[0].id]);
  assert.equal(useProfileStore.getState().profile.stats.favouritesCount, 1);
});

test("preserves CR-S07 main fix: result clicks retain no query after opt-out", () => {
  install({});
  useUIStore.setState({ allowSearchHistory: false });
  const event = useProfileStore.getState().recordTasteInteraction({
    type: "dish_result_click",
    surface: "search",
    dish: dishes[0],
    query: "private query",
  });
  assert.equal(event?.query, undefined);
  assert.equal(event?.applied, true);
  assert.ok(
    !JSON.stringify(useProfileStore.getState().tasteInteractionEvents).includes("private query"),
  );
});

for (const responseWhilePending of [false, true]) {
  test(`CR-R2-05 hydration preserves unrelated server favourites when save ${responseWhilePending ? "is pending" : "has completed"}`, async () => {
    const read = deferred<string[]>();
    const write = deferred<boolean>();
    install({ getFavouriteDishIds: () => read.promise, setFavourite: () => write.promise });
    useProfileStore.getState().syncProfile(true, userId);
    const save = useProfileStore.getState().toggleFavourite(dishes[1]);
    if (!responseWhilePending) {
      write.resolve(true);
      await save;
    }
    read.resolve([dishes[0].id]);
    await tick();
    assert.deepEqual(
      new Set(useProfileStore.getState().profile.favouriteDishIds),
      new Set([dishes[0].id, dishes[1].id]),
    );
    if (responseWhilePending) {
      write.resolve(true);
      await save;
    }
    assert.equal(useProfileStore.getState().profile.stats.favouritesCount, 2);
  });
}

test("CR-R2-05 hydration merges server favourites while a bulk write later rolls back", async () =>
  quiet(async () => {
    const read = deferred<string[]>();
    const write = deferred<void>();
    install({ getFavouriteDishIds: () => read.promise, addFavourites: () => write.promise });
    const save = useProfileStore.getState().addFavourites([dishes[1]]);
    useProfileStore.getState().syncProfile(true, userId);
    read.resolve([dishes[0].id]);
    await tick();
    assert.deepEqual(
      new Set(useProfileStore.getState().profile.favouriteDishIds),
      new Set([dishes[0].id, dishes[1].id]),
    );
    write.reject(new Error("bulk write rejected"));
    await save;
    assert.deepEqual(useProfileStore.getState().profile.favouriteDishIds, [dishes[0].id]);
    assert.equal(useProfileStore.getState().profile.stats.favouritesCount, 1);
  }));

for (const opennessFails of [false, true]) {
  test(`CR-R2-03 vector rollback preserves dependent vector consistency when later openness ${opennessFails ? "also fails" : "succeeds"}`, async () =>
    quiet(async () => {
      const vectorWrite = deferred<void>();
      const opennessWrite = deferred<void>();
      install({
        updateTasteVector: () => vectorWrite.promise,
        updateTasteProfile: () => opennessWrite.promise,
      });
      const before = useProfileStore.getState();
      const original = { ...before.tasteProfile, vector: before.profile.tasteVector };
      useProfileStore.setState({
        profile: { ...before.profile, tasteProfile: original },
        tasteProfile: original,
      });
      useProfileStore.getState().setTasteVector(dishes[0].tasteVector);
      useProfileStore.getState().setFoodOpenness("adventurous", "onboarding");
      if (!opennessFails) opennessWrite.resolve();
      vectorWrite.reject(new Error("vector rejected"));
      await tick();
      let state = useProfileStore.getState();
      assert.deepEqual(state.profile.tasteVector, before.profile.tasteVector);
      assert.deepEqual(state.profile.tasteProfile?.vector, before.profile.tasteVector);
      assert.deepEqual(state.tasteProfile.vector, before.profile.tasteVector);
      assert.equal(state.tasteProfile.foodOpenness, "adventurous");
      if (opennessFails) {
        opennessWrite.reject(new Error("openness rejected"));
        await tick();
        state = useProfileStore.getState();
        assert.equal(state.tasteProfile.foodOpenness, original.foodOpenness);
        assert.equal(state.profile.tasteProfile?.foodOpenness, original.foodOpenness);
        assert.deepEqual(state.tasteProfile.vector, before.profile.tasteVector);
      }
    }));
}

test("CR-R2-03 older openness rejection preserves a newer successful same-value edit", async () =>
  quiet(async () => {
    const first = deferred<void>();
    let calls = 0;
    install({
      updateTasteProfile: async () => {
        if (++calls === 1) return first.promise;
      },
    });
    useProfileStore.getState().setFoodOpenness("adventurous", "onboarding");
    useProfileStore.getState().setFoodOpenness("adventurous", "onboarding");
    first.reject(new Error("older openness rejected"));
    await tick();
    assert.equal(useProfileStore.getState().tasteProfile.foodOpenness, "adventurous");
    assert.equal(useProfileStore.getState().profile.tasteProfile?.foodOpenness, "adventurous");
  }));
