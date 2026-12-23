// Learned preferences belong to one account: cleared when it leaves, invisible to any other.
// A render test because sign-out reaches modules that need the React Native stubs. Run with
// `node scripts/test-render.mjs src/store/usePreferenceV3Store.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import {
  createInitialPreferenceStateV3,
  hasActivePreferenceSignals,
  type PreferenceDishInput,
} from "@/lib/ai/preferenceEngineV3";
import { setMockServiceProvider } from "@/lib/services/serviceProvider";
import { setConfiguredDataSource } from "@/lib/services/supabase/client";
import { selectPreferencesOwnedBy, usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";

const dish: PreferenceDishInput = {
  id: "dish-1",
  name: "Peanut Satay",
  price: 6,
  priceRange: "$",
  distanceMeters: 100,
  rating: 4,
  reviewCount: 3,
  tasteTags: [],
  tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
};

function setProfileId(id: string) {
  useProfileStore.setState((state) => ({ profile: { ...state.profile, id } }));
}

function resetSession() {
  setConfiguredDataSource("mock");
  setMockServiceProvider();
  useSessionStore.setState({
    hasHydrated: true,
    isAuthReady: true,
    isAuthenticated: true,
    authenticatedUserId: "user-a",
    sessionExpired: false,
  });
  setProfileId("user-a");
  usePreferenceV3Store.getState().resetPreferences();
}

function dislikeAs(id: string) {
  setProfileId(id);
  usePreferenceV3Store.getState().recordFeedback(dish, { action: "dislike" });
  assert.equal(usePreferenceV3Store.getState().ownerUserId, id);
  assert.ok(usePreferenceV3Store.getState().state.penalties.dislikedDishIds[dish.id]);
}

function assertCleared() {
  const { ownerUserId, state } = usePreferenceV3Store.getState();
  assert.equal(ownerUserId, null);
  assert.equal(hasActivePreferenceSignals(state), false);
}

beforeEach(resetSession);
afterEach(resetSession);

const waysOut: [string, () => void][] = [
  ["signing out", () => useSessionStore.getState().signOut()],
  ["an expired session", () => useSessionStore.getState().expireSession()],
  ["clearing the session", () => useSessionStore.getState().clearSession()],
  [
    "a SIGNED_OUT event",
    () =>
      useSessionStore
        .getState()
        .applyAuthStateFromSession({ isAuthenticated: false, userId: null }),
  ],
  [
    "switching to another account",
    () =>
      useSessionStore
        .getState()
        .applyAuthStateFromSession({ isAuthenticated: true, userId: "user-b" }),
  ],
];

for (const [name, leave] of waysOut) {
  test(`${name} clears the account's learned preferences`, () => {
    dislikeAs("user-a");
    leave();
    assertCleared();
  });
}

test("a guest's cold launch keeps what the guest told us", () => {
  useSessionStore.setState({ isAuthenticated: false, authenticatedUserId: null });
  dislikeAs("guest-user");
  useSessionStore.getState().applyAuthStateFromSession({ isAuthenticated: false, userId: null });

  assert.equal(usePreferenceV3Store.getState().ownerUserId, "guest-user");
  assert.ok(usePreferenceV3Store.getState().state.penalties.dislikedDishIds[dish.id]);
});

test("an account's leftovers are cleared at launch even when nobody is signed in", () => {
  dislikeAs("user-a");
  useSessionStore.setState({ isAuthenticated: false, authenticatedUserId: null });
  useSessionStore.getState().applyAuthStateFromSession({ isAuthenticated: false, userId: null });
  assertCleared();
});

test("the owner reads their preferences; anyone else reads a stable initial state", () => {
  dislikeAs("user-a");
  const store = usePreferenceV3Store.getState();

  assert.equal(selectPreferencesOwnedBy("user-a")(store), store.state);
  for (const other of ["user-b", "guest-user", null, undefined]) {
    const seen = selectPreferencesOwnedBy(other)(store);
    assert.equal(hasActivePreferenceSignals(seen), false);
    assert.deepEqual(seen.penalties, createInitialPreferenceStateV3().penalties);
    assert.equal(seen, selectPreferencesOwnedBy("user-c")(store), "same object every time");
  }
});
