// Settings and account fixes from the round-three page audit (SET-*). Run with
// `node scripts/test-render.mjs src/app/screens/profile/settings-account.render.test.tsx`.

import assert from "node:assert/strict";
import { createElement } from "react";
import { Alert, Dimensions } from "react-native";
import test, { afterEach, beforeEach } from "node:test";
import type * as ClipboardModule from "expo-clipboard";
import type * as ImagePickerModule from "expo-image-picker";

import { AddStallScreen } from "@/app/screens/profile/AddStallScreen";
import { BLOCKED_AND_HIDDEN_TITLE } from "@/app/screens/profile/BlockedAndHiddenScreen";
import { SettingsScreen } from "@/app/screens/profile/SettingsScreen";
import { StallSubmissionsScreen } from "@/app/screens/profile/StallSubmissionsScreen";
import { SettingsRow } from "@/components/settings/SettingsRow";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { StallAlertsSettings } from "@/components/settings/StallAlertsSettings";
import { PendingDeletionBanner } from "@/features/auth/PendingDeletionBanner";
import {
  clearExperimentOverrides,
  resetExperimentSession,
  setExperimentFlagSource,
} from "@/lib/experiments/experiments";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useStallSubmissionStore } from "@/store/useStallSubmissionStore";
import { useUIStore } from "@/store/useUIStore";
import { DEFAULT_PUSH_PREFERENCES } from "@/types/domain";
import { cleanup, render, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

// The module stubs themselves (src/test/renderPreload.cjs), so a test can swap one function.
const Clipboard = require("expo-clipboard") as typeof ClipboardModule;
const ImagePicker = require("expo-image-picker") as typeof ImagePickerModule;

type AlertCall = { title: string; message?: string };
let alerts: AlertCall[] = [];
const originalAlert = Alert.alert;
const restores: (() => void)[] = [];

/** Swaps a property for the length of one test. */
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

beforeEach(async () => {
  await enterScenario("user");
  alerts = [];
  Alert.alert = ((title: string, message?: string) => {
    alerts.push({ title, message });
  }) as typeof Alert.alert;
});

afterEach(async () => {
  await cleanup();
  Alert.alert = originalAlert;
  while (restores.length) restores.pop()?.();
  setExperimentFlagSource(undefined);
  resetExperimentSession();
  clearExperimentOverrides();
});

const pendingIn30Days = () => ({
  scheduledFor: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
});

// --- SET-10: pending deletion -------------------------------------------------------------

test("with a deletion pending, Settings shows Keep my account first and hides Delete account", async () => {
  stub(getHungryService().auth, "getPendingAccountDeletion", async () => pendingIn30Days());
  const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
  const text = view.text();
  assert.match(text, /Keep my account/);
  assert.ok(
    text.indexOf("Deletion scheduled for") < text.indexOf("Your taste"),
    "the banner comes before the first section",
  );
  assert.equal(view.findByText("Delete account"), null);
});

test("without a pending deletion, Delete account is offered", async () => {
  stub(getHungryService().auth, "getPendingAccountDeletion", async () => null);
  const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
  assert.ok(view.findByText("Delete account"));
  assert.doesNotMatch(view.text(), /Keep my account/);
});

// --- SET-X2: Keep my account when nothing was cancelled --------------------------------------

test("Keep my account does not claim success when the deletion already started", async () => {
  stub(getHungryService().auth, "getPendingAccountDeletion", async () => pendingIn30Days());
  stub(getHungryService().auth, "cancelAccountDeletion", async () => false);
  stub(getHungryService().auth, "isAccountDeletionProcessing", async () => true);
  const view = await render(createElement(PendingDeletionBanner));
  await view.press(view.findByText("Keep my account"));
  await view.settle();
  assert.notEqual(useUIStore.getState().toast?.message, "Account deletion cancelled.");
  assert.deepEqual(
    alerts.map((call) => call.title),
    ["Deletion already started"],
  );
});

test("SET-X2: Keep my account after a cancel elsewhere says it is not scheduled, not 'already started'", async () => {
  let pending: { scheduledFor: string } | null = pendingIn30Days();
  stub(getHungryService().auth, "getPendingAccountDeletion", async () => pending);
  // Another device kept the account first; nothing is left to cancel or process.
  stub(getHungryService().auth, "cancelAccountDeletion", async () => {
    pending = null;
    return false;
  });
  stub(getHungryService().auth, "isAccountDeletionProcessing", async () => false);
  const view = await render(createElement(PendingDeletionBanner));
  await view.press(view.findByText("Keep my account"));
  await view.settle();
  assert.deepEqual(alerts, []);
  assert.equal(useUIStore.getState().toast?.message, "Your account is not scheduled for deletion.");
  assert.equal(view.findByText("Keep my account"), null, "the banner goes away");
});

test("Keep my account confirms when the request was cancelled", async () => {
  let pending: { scheduledFor: string } | null = pendingIn30Days();
  stub(getHungryService().auth, "getPendingAccountDeletion", async () => pending);
  stub(getHungryService().auth, "cancelAccountDeletion", async () => {
    pending = null;
    return true;
  });
  const reported: boolean[] = [];
  const view = await render(
    <PendingDeletionBanner onPendingChange={(value: boolean) => void reported.push(value)} />,
  );
  await view.press(view.findByText("Keep my account"));
  await view.settle();
  assert.equal(useUIStore.getState().toast?.message, "Account deletion cancelled.");
  assert.doesNotMatch(view.text(), /Keep my account/);
  assert.equal(reported.at(-1), false);
});

test("a failed cancel names the support address", async () => {
  stub(getHungryService().auth, "getPendingAccountDeletion", async () => pendingIn30Days());
  stub(getHungryService().auth, "cancelAccountDeletion", async () => {
    throw new Error("offline");
  });
  const view = await render(createElement(PendingDeletionBanner));
  await view.press(view.findByText("Keep my account"));
  await view.settle();
  assert.equal(alerts[0]?.title, "Could not cancel deletion");
  assert.match(alerts[0]?.message ?? "", /usehungrysingapore@gmail\.com/);
});

// --- SET-11: merchant owner refused by the deletion RPC -------------------------------------

test("a deletion refused because the user owns a business explains the hand-over", async () => {
  const auth = getHungryService().auth;
  stub(auth, "getPendingAccountDeletion", async () => null);
  stub(auth, "getAccountDeletionBlocker", async () => null);
  stub(auth, "sendAccountDeletionCode", async () => undefined);
  stub(auth, "requestAccountDeletion", async () => {
    throw new Error('new row violates "merchant_owner_must_transfer"');
  });
  const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
  await view.press(view.findByText("Delete account"));
  await view.press(view.findByText("Email me a code"));
  await view.settle();
  const input = view.container.ownerDocument.querySelector("input") as HTMLInputElement | null;
  assert.ok(input, "the code dialog is open");
  await view.type(input, "12345678");
  // The code dialog's own "Delete account" button is the last one on the page.
  const deleteButtons = Array.from(
    view.container.ownerDocument.querySelectorAll<HTMLElement>("*"),
  ).filter((node) => node.childNodes.length === 1 && node.textContent === "Delete account");
  await view.press(deleteButtons.at(-1) ?? null);
  await view.settle();
  assert.match(view.text(), /Transfer your business first/);
  assert.doesNotMatch(view.text(), /Deletion request failed/);
});

// --- SET-12: Your taste is always open, above Notifications (sh, 2026-11-04) -----------------

test("Your taste is always open: its rows show, and the header does not fold", async () => {
  const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
  assert.ok(view.findByText("Meal budget"), "the rows are showing");
  assert.equal(view.findByLabel(/^Your taste, /), null, "no fold button with a summary");
  assert.equal(view.findByLabel("Your taste"), null, "it is not a button");
});

test("a signed-out viewer sees Your taste open too", async () => {
  await enterScenario("guest");
  const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
  assert.ok(view.findByText("Meal budget"));
});

test("SET-V4: a Settings dining edit tags surface settings, and an unchanged finish sends nothing", async () => {
  const { TasteQuizScreen } =
    require("@/app/screens/onboarding/TasteQuizScreen") as typeof import("@/app/screens/onboarding/TasteQuizScreen");
  const { useProfileStore } =
    require("@/store/useProfileStore") as typeof import("@/store/useProfileStore");
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: [], maxDishBudget: undefined },
  }));
  const params = { mode: "profile", initialPhase: "dietary", source: "settings" };
  const dietaryEvents = () =>
    getTrackedAnalyticsEvents().filter((record) => record.event === "dietary_preferences_set");
  const continueButton = (view: Awaited<ReturnType<typeof renderScreen>>) =>
    (Array.from(document.body.querySelectorAll("*")) as HTMLElement[])
      .filter((el) => el.childNodes.length === 1 && el.textContent === "Continue")
      .at(-1) ?? null;

  clearTrackedAnalyticsEvents();
  let view = await renderScreen(TasteQuizScreen as never, { name: "TasteQuiz", params });
  await view.press(continueButton(view));
  assert.equal(dietaryEvents().length, 0, "nothing changed, so no dietary event");
  await view.unmount();

  view = await renderScreen(TasteQuizScreen as never, { name: "TasteQuiz", params });
  await view.press(view.findByLabel("Dietary preference Vegetarian"));
  await view.press(continueButton(view));
  assert.deepEqual(
    dietaryEvents().map((record) => record.properties),
    [{ flag_count: 1, surface: "settings" }],
  );
});

// --- SET-4, SET-15, SET-19, SET-14 ----------------------------------------------------------

test("Settings drops archived-posts copy, shows left-handed mode only to merchants, and Privacy policy is a link", async () => {
  // Follow connections and the Food Portfolio are on in production; this pins the archived state.
  const flagValues = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const saved = { ...flagValues };
  flagValues.foodPortfolioEnabled = false;
  flagValues.followConnectionsEnabled = false;
  try {
    const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
    assert.doesNotMatch(view.text(), /posts/i);
    assert.equal(view.findByText("Left-handed mode"), null);
    assert.equal(view.findByText("Sign in or create an account"), null);
    assert.equal(
      view.findByText(BLOCKED_AND_HIDDEN_TITLE),
      null,
      "blocked people is archived with follows",
    );
    assert.equal(
      view.findByLabel("Profile visibility"),
      null,
      "profile visibility is archived too",
    );
    const privacy = view.findByLabel("Privacy policy");
    assert.equal(privacy?.getAttribute("role"), "link");

    await enterScenario("merchant");
    const merchantView = await renderScreen(SettingsScreen as never, { name: "Settings" });
    assert.ok(merchantView.findByText("Left-handed mode"));
    assert.match(merchantView.text(), /add button on your merchant menu/);
  } finally {
    Object.assign(flagValues, saved);
  }
});

test("Blocked people and Profile visibility come back when a build opts in to follow connections", async () => {
  const flagValues = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const saved = flagValues.followConnectionsEnabled;
  flagValues.followConnectionsEnabled = true;
  try {
    const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
    assert.ok(view.findByText(BLOCKED_AND_HIDDEN_TITLE));
    assert.ok(view.findByText("Profile visibility"));
  } finally {
    flagValues.followConnectionsEnabled = saved;
  }
});

test("a tap on the Version row copies it", async () => {
  const copied: string[] = [];
  stub(Clipboard, "setStringAsync", (async (value: string) => {
    copied.push(value);
    return true;
  }) as typeof Clipboard.setStringAsync);
  const view = await renderScreen(SettingsScreen as never, { name: "Settings" });
  await view.press(view.findByLabel("Version"));
  await view.settle();
  assert.equal(copied.length, 1);
  assert.match(copied[0], /^Hungry /);
  assert.equal(useUIStore.getState().toast?.message, "Version copied.");
});

// --- SET-13 ---------------------------------------------------------------------------------

test("row labels and values are not cut off at 2x text", async () => {
  const longValue = "someone.with.a.very.long.email.address@example.com.sg";
  const before = await render(
    createElement(SettingsRow, { editorial: true, label: "Email", value: longValue, onPress() {} }),
  );
  assert.match(before.html(), /line-clamp|text-overflow: ellipsis|-webkit-box/);
  await before.unmount();

  const originalGet = Dimensions.get;
  stub(Dimensions, "get", ((dimension: "window" | "screen") => ({
    ...originalGet(dimension),
    fontScale: 2,
  })) as typeof Dimensions.get);
  const large = await render(
    createElement(SettingsRow, { editorial: true, label: "Email", value: longValue, onPress() {} }),
  );
  assert.doesNotMatch(large.html(), /line-clamp|text-overflow: ellipsis|-webkit-box/);
});

// --- SET-3, SET-16 --------------------------------------------------------------------------

test("Notifications has no switch for likes and follows while followers are archived", async () => {
  const push = getHungryService().push;
  stub(push, "getPreferences", async () => ({ ...DEFAULT_PUSH_PREFERENCES }));
  const flagValues = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const saved = flagValues.followConnectionsEnabled;
  flagValues.followConnectionsEnabled = false;
  try {
    const view = await render(createElement(StallAlertsSettings));
    assert.equal(view.findByLabel("Likes and people you follow"), null);
    assert.ok(view.findByLabel("Mealtime ideas"));
    assert.ok(view.findByLabel("Push notifications"));
  } finally {
    flagValues.followConnectionsEnabled = saved;
  }
});

test("Notifications has one switch for likes and follows that saves social_activity when followers are on", async () => {
  const flagValues = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const saved = flagValues.followConnectionsEnabled;
  flagValues.followConnectionsEnabled = true;
  try {
    const updates: Record<string, unknown>[] = [];
    const push = getHungryService().push;
    stub(push, "getPreferences", async () => ({ ...DEFAULT_PUSH_PREFERENCES }));
    stub(push, "updatePreferences", async (next) => {
      updates.push(next);
      return { ...DEFAULT_PUSH_PREFERENCES, ...next };
    });
    const view = await render(createElement(StallAlertsSettings));
    const row = view.findByLabel("Likes and people you follow");
    await view.press(row);
    await view.settle();
    // The row toggles to the opposite of what it shows, so false proves it showed on (the default).
    assert.deepEqual(updates, [{ socialActivity: false }]);
  } finally {
    flagValues.followConnectionsEnabled = saved;
  }
});

test("while the phone blocks notifications, a saved alert still shows on and can be turned off", async () => {
  const device = require("expo-device") as { isDevice: boolean };
  stub(device, "isDevice", true);
  const notifications = require("expo-notifications") as {
    getPermissionsAsync: () => Promise<{ granted: boolean; status: string }>;
  };
  stub(notifications, "getPermissionsAsync", async () => ({ granted: false, status: "denied" }));
  const updates: Record<string, unknown>[] = [];
  const push = getHungryService().push;
  stub(push, "getPreferences", async () => ({ ...DEFAULT_PUSH_PREFERENCES, weeklyPicks: true }));
  stub(push, "updatePreferences", async (next) => {
    updates.push(next);
    return { ...DEFAULT_PUSH_PREFERENCES, ...next };
  });
  const view = await render(createElement(StallAlertsSettings));
  assert.match(view.text(), /Notifications are off for Hungry/);
  const weekly = view.findByLabel("Weekly picks");
  await view.press(weekly);
  await view.settle();
  // false proves the switch showed the saved "on" despite the block.
  assert.deepEqual(updates, [{ weeklyPicks: false }]);
  assert.equal(alerts.length, 0, "turning off never asks for permission");
});

test("Notifications saves the master opt-out without changing category preferences", async () => {
  const push = getHungryService().push;
  const preferences = { ...DEFAULT_PUSH_PREFERENCES, pushEnabled: true, weeklyPicks: true };
  const updates: Record<string, unknown>[] = [];
  stub(push, "getPreferences", async () => preferences);
  stub(push, "updatePreferences", async (next) => {
    updates.push(next);
    return { ...preferences, ...next };
  });
  const view = await render(createElement(StallAlertsSettings));
  await view.press(view.findByLabel("Push notifications"));
  await view.settle();
  assert.deepEqual(updates, [{ pushEnabled: false }]);
});

// --- SET-22 ---------------------------------------------------------------------------------

test("AddStall says so when the photo picker fails instead of failing silently", async () => {
  stub(ImagePicker, "launchImageLibraryAsync", (async () => {
    throw new Error("picker unavailable");
  }) as typeof ImagePicker.launchImageLibraryAsync);
  const view = await renderScreen(AddStallScreen as never, { name: "AddStall" });
  await view.press(view.findByLabel("Choose stall photos"));
  await view.settle();
  assert.equal(
    useUIStore.getState().toast?.message,
    "Couldn't open your photos. Please try again.",
  );
});

test("AddStall scrolls up to the first mistake on Submit", async () => {
  const scrolledTo: number[] = [];
  const originalScroll = Element.prototype.scroll;
  Element.prototype.scroll = ((options: ScrollToOptions) => {
    scrolledTo.push(options.top ?? 0);
  }) as never;
  // jsdom has no layout: Photos, the first mistake, starts 120 down the page and the name 400.
  const originalOffset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop")!;
  Object.defineProperty(HTMLElement.prototype, "offsetTop", {
    configurable: true,
    get(this: HTMLElement) {
      const start = this.firstElementChild?.textContent ?? "";
      return start === "Photos" ? 120 : start.startsWith("Stall name") ? 400 : 0;
    },
  });
  restores.push(() => {
    Element.prototype.scroll = originalScroll;
    Object.defineProperty(HTMLElement.prototype, "offsetTop", originalOffset);
  });
  const view = await renderScreen(AddStallScreen as never, { name: "AddStall" });
  await view.press(view.findByText("Submit stall"));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(view.findByText("At least one stall photo is required."));
  assert.deepEqual(scrolledTo, [104], "16 above the Photos heading");
});

test("SET-V5: an unconfirmed stall submission points to My submissions instead of 'try again'", async () => {
  const { resolveSubmitErrorMessage } =
    require("@/app/screens/profile/AddStallScreen") as typeof import("@/app/screens/profile/AddStallScreen");
  const { StallSubmissionUnconfirmedError } =
    require("@/lib/services/supabase/supabaseService") as typeof import("@/lib/services/supabase/supabaseService");
  assert.match(
    resolveSubmitErrorMessage(new StallSubmissionUnconfirmedError()),
    /Check My submissions before trying again/,
  );
  assert.equal(
    resolveSubmitErrorMessage(new Error("schema cache")),
    "Couldn't submit the stall. Please try again.",
  );
});

// --- SET-21 ---------------------------------------------------------------------------------

test("a submission card reads its status detail and date", async () => {
  const createdAt = new Date("2026-10-01T04:00:00Z").toISOString();
  const rows = [
    {
      id: "s1",
      userId: "u1",
      stallName: "Ah Seng Wanton Mee",
      imageUrl: "",
      status: "pending",
      createdAt,
      updatedAt: createdAt,
      menuItems: [],
      deliveryLinks: [],
    },
  ];
  stub(getHungryService().contributions, "listMyDiscoveredStalls", (async () => rows) as never);
  useStallSubmissionStore.setState({ submissions: rows, isLoaded: true } as never);
  const view = await renderScreen(StallSubmissionsScreen as never, { name: "StallSubmissions" });
  const card = view.findByLabel(/^Ah Seng Wanton Mee, /);
  assert.ok(card);
  assert.match(card.getAttribute("aria-label") ?? "", /Submitted /);
});
