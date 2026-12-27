// Profile: pinned medals survive signing out on the same mounted screen, and the Taste Palette
// button counts only this account's avoids.
// Run with `node scripts/test-render.mjs src/app/screens/profile/ProfileHomeScreen.render.test.tsx`.
import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { ProfileHomeScreen } from "@/app/screens/profile/ProfileHomeScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { usePassportStore } from "@/store/usePassportStore";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useStallSubmissionStore } from "@/store/useStallSubmissionStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
const savedFlags = { ...flags };

beforeEach(async () => {
  await enterScenario("user");
  flags.passportEnabled = true;
});
afterEach(async () => {
  await cleanup();
  usePreferenceV3Store.getState().resetPreferences();
  Object.assign(flags, savedFlags);
});

test("signing out while Profile is mounted keeps the hook order and shows the guest page", async () => {
  // Medals are kept per account; this one has saved dishes, so "curator" is past level 0.
  const ownerUserId = useProfileStore.getState().profile.id;
  usePassportStore.setState({ ownerUserId, pinnedAchievementIds: ["curator"] });
  const view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.ok(view.findByTestId("profile-pinned-medals"));

  await act(async () => useSessionStore.setState({ isAuthenticated: false }));
  assert.ok(view.findByText("Your Hungry profile"));
  assert.equal(view.findByTestId("profile-pinned-medals"), null);

  await act(async () => useSessionStore.setState({ isAuthenticated: true }));
  assert.ok(view.findByTestId("profile-pinned-medals"));
});

test("the Taste Palette button counts the owner's avoids and ignores another account's", async () => {
  const dish = getDataRepository().listPopularNearby()[0]!;
  usePreferenceV3Store.getState().recordFeedback(dish, { action: "dislike" });
  let view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.match(view.text(), /\d avoids?/);
  await view.unmount();

  usePreferenceV3Store.setState({ ownerUserId: "someone-else" });
  view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.doesNotMatch(view.text(), /\d avoids?/);
});

test("someone with no submissions can still reach the page that adds a stall", async () => {
  useStallSubmissionStore.setState({ submissions: [] });
  const view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  await view.press(view.findByText("Suggest a missing stall"));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: ["StallSubmissions"],
  });
});
