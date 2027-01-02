// Email and password on Login, Create account and the onboarding account step (sh removed the
// emailed sign-in code on 2027-01-02), plus the screens around them.
// Run with `npm run test:render`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach, beforeEach } from "node:test";

import { AUTH_COMPACT_LOGO_SIZE } from "@/app/screens/auth/AuthScreenShell";
import { EmailVerificationScreen } from "@/app/screens/auth/EmailVerificationScreen";
import { ForgotPasswordScreen } from "@/app/screens/auth/ForgotPasswordScreen";
import { LoginScreen } from "@/app/screens/auth/LoginScreen";
import { OnboardingAuthScreen } from "@/app/screens/onboarding/OnboardingAuthScreen";
import { ResetPasswordScreen } from "@/app/screens/auth/ResetPasswordScreen";
import { ResetPasswordSuccessScreen } from "@/app/screens/auth/ResetPasswordSuccessScreen";
import { SignUpScreen } from "@/app/screens/auth/SignUpScreen";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import { resetHapticThrottle } from "@/lib/haptics";
import {
  EXPERIMENTS,
  clearExperimentOverrides,
  resetExperimentSession,
  setExperimentFlagSource,
  setExperimentOverride,
} from "@/lib/experiments/experiments";
import {
  getHungryService,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { setConfiguredDataSource } from "@/lib/services/supabase/client";
import type { Session } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, createFakeNavigation, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

beforeEach(async () => {
  clearTrackedAnalyticsEvents();
  useUIStore.setState({ toast: null } as never);
  await enterScenario("guest");
});
afterEach(async () => {
  await cleanup();
  setExperimentFlagSource(undefined);
  resetExperimentSession();
  clearExperimentOverrides();
});

const inputs = (view: RenderResult) =>
  Array.from(view.container.ownerDocument.querySelectorAll("input")) as HTMLInputElement[];

const events = (name: string) =>
  getTrackedAnalyticsEvents().filter((event) => event.event === name);

/** Replaces service methods for one test and puts them back. */
function stubAuth<K extends keyof ReturnType<typeof getHungryService>["auth"]>(
  stubs: Partial<Record<K, unknown>>,
) {
  const auth = getHungryService().auth as unknown as Record<string, unknown>;
  const originals: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(stubs)) {
    originals[key] = auth[key];
    auth[key] = value;
  }
  return () => {
    for (const [key, value] of Object.entries(originals)) auth[key] = value;
  };
}

/** The account service answers that the email and password do not belong together. */
const refuse = async () => {
  // A real answer comes well after the button's own tap, so the error buzz is not throttled away.
  await new Promise((resolve) => setTimeout(resolve, 100));
  throw Object.assign(new Error("Invalid login credentials"), { code: "invalid_credentials" });
};

/** Collects the notification haptics a screen asks for. */
function recordNotifications(played: string[]) {
  const native = require("expo-haptics") as { notificationAsync: unknown };
  const original = native.notificationAsync;
  native.notificationAsync = async (type: unknown) => void played.push(String(type));
  resetHapticThrottle();
  return () => {
    native.notificationAsync = original;
  };
}

async function signIn(view: RenderResult, password = "a-Strong-passw0rd!") {
  await view.type(inputs(view)[0], "mei@example.sg");
  await view.type(inputs(view)[1], password);
  await submit(view);
}

async function submit(view: RenderResult) {
  await view.press(view.findByText("Sign in"));
  await new Promise((resolve) => setTimeout(resolve, 150));
  await view.settle();
}

/** The onboarding screen asks its parent navigator to open the sign-in screens. */
function onboardingNavigation() {
  const parent = createFakeNavigation();
  return { parent, navigation: { ...createFakeNavigation(), getParent: () => parent } };
}

test("no sign-in or sign-up form offers an emailed code", async () => {
  for (const [Screen, name, fields] of [
    [LoginScreen, "Login", 2],
    [SignUpScreen, "SignUp", 3],
    [OnboardingAuthScreen, "OnboardingAuth", 3],
  ] as const) {
    const view = await renderScreen(Screen as never, { name });
    assert.equal(inputs(view).length, fields, name);
    assert.doesNotMatch(view.text(), /Email me a code|Use a password instead/, name);
    await view.unmount();
  }
});

test("a wrong password marks the field itself, and typing clears it", async () => {
  const played: string[] = [];
  const restoreHaptic = recordNotifications(played);
  const restore = stubAuth({ signIn: refuse });
  try {
    const navigation = createFakeNavigation();
    const view = await renderScreen(LoginScreen as never, { name: "Login", navigation });
    await signIn(view);
    assert.match(view.text(), /Incorrect email or password\./);
    assert.equal(
      view.container.querySelector('[role="alert"]'),
      null,
      "the message sits under the field, not in a box",
    );
    assert.equal(played.length, 1, "one error vibration");

    await view.type(inputs(view)[1], "another-try");
    assert.doesNotMatch(view.text(), /Incorrect email or password/);

    await submit(view);
    assert.match(view.text(), /Incorrect email or password/);
    await view.type(inputs(view)[0], "mei.tan@example.sg");
    assert.doesNotMatch(view.text(), /Incorrect email or password/, "the email may be the slip");

    await view.press(view.findByLabel("Forgot password?"));
    assert.deepEqual(navigation.calls.at(-1), {
      method: "navigate",
      args: ["ForgotPassword", { email: "mei.tan@example.sg" }],
    });
  } finally {
    restore();
    restoreHaptic();
  }
});

test("other sign-in failures do not blame the password", async () => {
  const restore = stubAuth({
    signIn: async () => {
      throw Object.assign(new Error("slow down"), { code: "over_request_rate_limit", status: 429 });
    },
  });
  try {
    const view = await renderScreen(LoginScreen as never, { name: "Login" });
    await signIn(view);
    assert.ok(view.container.querySelector('[role="alert"]'));
    assert.doesNotMatch(view.text(), /Incorrect email or password/);
  } finally {
    restore();
  }
});

test("a wrong password in onboarding is marked the same way, and the reset has the address", async () => {
  const restore = stubAuth({ signIn: refuse });
  setConfiguredDataSource("supabase");
  try {
    const { parent, navigation } = onboardingNavigation();
    const view = await renderScreen(OnboardingAuthScreen as never, {
      name: "OnboardingAuth",
      navigation: navigation as never,
    });
    await view.press(view.findByText("Sign in"));
    await view.type(inputs(view)[0], "mei@example.sg");
    await view.type(inputs(view)[1], "a-Strong-passw0rd!");
    const signInLabels = Array.from(
      view.container.ownerDocument.querySelectorAll('[aria-label="Sign in"]'),
    ) as HTMLElement[];
    await view.press(signInLabels.at(-1) ?? null);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await view.settle();
    assert.match(view.text(), /Incorrect email or password\./);
    assert.equal(view.container.querySelector('[role="alert"]'), null);
    await view.press(view.findByLabel("Forgot password?"));
    assert.deepEqual(parent.calls.at(-1), {
      method: "navigate",
      args: ["AuthStack", { screen: "ForgotPassword", params: { email: "mei@example.sg" } }],
    });
  } finally {
    setConfiguredDataSource("mock");
    restore();
  }
});

test("Create account repeats the reason the person came for", async () => {
  const view = await renderScreen(SignUpScreen as never, {
    name: "SignUp",
    params: { reason: "Sign in to save dishes" },
  });
  assert.match(view.text(), /Sign in to save dishes/);
  assert.match(view.text(), /A nickname is fine/);
});

/** Leaves the field the way a person does, so onBlur runs. */
async function leaveField(view: RenderResult, input: HTMLInputElement) {
  input.focus();
  input.blur();
  await view.settle();
}

test("a mistyped provider domain offers the likely address, and one tap uses it", async () => {
  const view = await renderScreen(LoginScreen as never, { name: "Login" });
  await view.type(inputs(view)[0], "mei@gmial.com");
  await leaveField(view, inputs(view)[0]);
  assert.match(view.text(), /Did you mean/);
  await view.press(view.findByLabel("Use this address: mei@gmail.com"));
  assert.equal(inputs(view)[0].value, "mei@gmail.com");
  assert.doesNotMatch(view.text(), /Did you mean/);
});

test("Forgot password carries the address typed on Login", async () => {
  const navigation = createFakeNavigation();
  const view = await renderScreen(LoginScreen as never, { name: "Login", navigation });
  await view.type(inputs(view)[0], " Mei@Example.SG ");
  await view.press(view.findByLabel("Forgot password?"));
  assert.deepEqual(navigation.calls.at(-1), {
    method: "navigate",
    args: ["ForgotPassword", { email: "mei@example.sg" }],
  });
});

test("a sign-in that is accepted but whose profile cannot load shows Try again, and retry finishes", async () => {
  const profile = getHungryService().profile;
  const accountProfile = await profile.getProfile();
  // One read that failed: the promise stays rejected, as the account service hands it over.
  const failedRead = Promise.reject(new Error("profile read failed"));
  void failedRead.then(undefined, () => undefined);
  const session = {
    userId: "user-1",
    accessToken: "t",
    refreshToken: "r",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    profile: accountProfile,
    profileReady: failedRead,
  } as unknown as Session;
  const restore = stubAuth({
    signIn: async () => session,
    getCurrentSession: async () => ({ ...session, profileReady: undefined }),
  });
  // Mock mode never fails a sync; the account-backed mode does.
  const original = getServiceProvider();
  setServiceProvider({ ...original, mode: "supabase" });
  const reported: unknown[] = [];
  const realError = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") reported.push(args[2]);
  };
  try {
    const view = await renderScreen(LoginScreen as never, { name: "Login" });
    await signIn(view);
    assert.match(view.text(), /couldn't load your taste profile/);
    assert.equal(useSessionStore.getState().isAuthenticated, false);
    assert.deepEqual(reported[0], { screen: "login", action: "profile_sync" });

    await view.press(view.findByText("Try again"));
    await view.settle();
    assert.doesNotMatch(view.text(), /couldn't load your taste profile/);
    assert.equal(useSessionStore.getState().isAuthenticated, true);
  } finally {
    console.error = realError;
    globals.__DEV__ = previousDev;
    setServiceProvider(original);
    restore();
  }
});

test("the name field stops at 40 characters", async () => {
  const view = await renderScreen(SignUpScreen as never, { name: "SignUp" });
  assert.equal(inputs(view)[0].getAttribute("maxlength"), "40");
});

test("the verify screen has one primary action and no arrival toast", async () => {
  const navigation = createFakeNavigation();
  const view = await renderScreen(EmailVerificationScreen as never, {
    name: "EmailVerification",
    navigation,
    params: { email: "Mei@Example.SG" },
  });
  await view.settle();
  assert.match(view.text(), /mei@example\.sg/);
  assert.ok(view.findByText("Wrong email? Change it"));
  assert.ok(view.findByText("Verify email"));
  assert.equal((useUIStore.getState() as { toast?: unknown }).toast ?? null, null);
  await view.press(view.findByText("Sign in"));
  assert.deepEqual(navigation.calls.at(-1), {
    method: "navigate",
    args: ["Login", { email: "mei@example.sg" }],
  });
  await view.press(view.findByText("Wrong email? Change it"));
  assert.equal(navigation.calls.at(-1)?.method, "goBack");
});

test("Forgot password turns into Check your inbox once the link is sent", async () => {
  const restore = stubAuth({ forgotPassword: async () => undefined });
  try {
    const view = await renderScreen(ForgotPasswordScreen as never, {
      name: "ForgotPassword",
      params: { email: "mei@example.sg" },
    });
    assert.match(view.text(), /Forgot password/);
    await view.press(view.findByText("Send reset link"));
    await view.settle();
    assert.match(view.text(), /Check your inbox/);
    assert.doesNotMatch(view.text(), /Forgot password/);
  } finally {
    restore();
  }
});

test("Forgot password offers the likely address when the domain is a typo", async () => {
  const view = await renderScreen(ForgotPasswordScreen as never, { name: "ForgotPassword" });
  await view.type(inputs(view)[0], "mei@gmial.com");
  await leaveField(view, inputs(view)[0]);
  assert.match(view.text(), /Did you mean/);
});

test("a reset asks for the new password once, signs out other devices, and says so", async () => {
  const calls: unknown[][] = [];
  const restore = stubAuth({
    updatePassword: async () => undefined,
    signOut: async (...args: unknown[]) => {
      calls.push(args);
    },
  });
  const original = getServiceProvider();
  setServiceProvider({ ...original, mode: "supabase" });
  setConfiguredDataSource("supabase");
  try {
    const navigation = createFakeNavigation();
    const view = await renderScreen(ResetPasswordScreen as never, {
      name: "ResetPassword",
      navigation,
      params: { email: "mei@example.sg", recoveryVerified: true },
    });
    await view.settle();
    assert.equal(inputs(view).length, 1);
    await view.type(inputs(view)[0], "a-Strong-passw0rd!");
    await view.press(view.findByText("Update password"));
    await view.settle();
    assert.deepEqual(calls, [[{ scope: "others" }]]);
    assert.deepEqual(navigation.calls.at(-1), {
      method: "navigate",
      args: ["ResetPasswordSuccess", { otherDevicesSignedOut: true }],
    });
    assert.equal(events("password_reset_completed").length, 1);
  } finally {
    setServiceProvider(original);
    restore();
  }
});

test("a failed sign-out of other devices does not stop the reset from finishing", async () => {
  const restore = stubAuth({
    updatePassword: async () => undefined,
    signOut: async () => {
      throw new Error("offline");
    },
  });
  const original = getServiceProvider();
  setServiceProvider({ ...original, mode: "supabase" });
  setConfiguredDataSource("supabase");
  const realError = console.error;
  console.error = () => undefined;
  try {
    const navigation = createFakeNavigation();
    const view = await renderScreen(ResetPasswordScreen as never, {
      name: "ResetPassword",
      navigation,
      params: { email: "mei@example.sg", recoveryVerified: true },
    });
    await view.settle();
    await view.type(inputs(view)[0], "a-Strong-passw0rd!");
    await view.press(view.findByText("Update password"));
    await view.settle();
    assert.deepEqual(navigation.calls.at(-1), {
      method: "navigate",
      args: ["ResetPasswordSuccess", { otherDevicesSignedOut: false }],
    });
  } finally {
    console.error = realError;
    setServiceProvider(original);
    restore();
  }
});

test("a rejected new password stays on the form with the reason inline", async () => {
  const restore = stubAuth({
    updatePassword: async () => {
      throw Object.assign(new Error("Password is known to be weak"), { code: "weak_password" });
    },
  });
  const original = getServiceProvider();
  setServiceProvider({ ...original, mode: "supabase" });
  setConfiguredDataSource("supabase");
  try {
    const navigation = createFakeNavigation();
    const view = await renderScreen(ResetPasswordScreen as never, {
      name: "ResetPassword",
      navigation,
      params: { email: "mei@example.sg", recoveryVerified: true },
    });
    await view.settle();
    await view.type(inputs(view)[0], "a-Strong-passw0rd!");
    await view.press(view.findByText("Update password"));
    await view.settle();
    assert.ok(view.container.querySelector('[role="alert"]'));
    assert.notEqual(navigation.calls.at(-1)?.args[0], "ResetPasswordSuccess");
  } finally {
    setServiceProvider(original);
    restore();
  }
});

test("the success screen says other devices were signed out only when they were", async () => {
  useSessionStore.setState({ isAuthenticated: true });
  const signedOut = await renderScreen(ResetPasswordSuccessScreen as never, {
    name: "ResetPasswordSuccess",
    params: { otherDevicesSignedOut: true },
  });
  assert.match(signedOut.text(), /signed you out on your other devices/);
  await cleanup();
  const plain = await renderScreen(ResetPasswordSuccessScreen as never, {
    name: "ResetPasswordSuccess",
  });
  assert.doesNotMatch(plain.text(), /other devices/);
});

test("the compact auth header is the 48pt mark alone, and the long auth screens use it", async () => {
  const shell = readFileSync("src/app/screens/auth/AuthScreenShell.tsx", "utf8");
  assert.equal(AUTH_COMPACT_LOGO_SIZE, 48);
  assert.match(shell, /compact \? AUTH_COMPACT_LOGO_SIZE : HUNGRY_LOGO_STANDARD_SIZE/);
  assert.match(shell, /showWordmark=\{!compact\}/);
  for (const file of [
    "LoginScreen",
    "SignUpScreen",
    "EmailVerificationScreen",
    "ResetPasswordScreen",
    "ResetPasswordSuccessScreen",
  ]) {
    assert.match(readFileSync(`src/app/screens/auth/${file}.tsx`, "utf8"), /\bcompact\b/, file);
  }
});

test("the onboarding password forms use labelled fields, like Login and Create account", async () => {
  const parent = createFakeNavigation();
  const navigation = { ...createFakeNavigation(), getParent: () => parent };
  const view = await renderScreen(OnboardingAuthScreen as never, {
    name: "OnboardingAuth",
    navigation: navigation as never,
  });
  for (const input of inputs(view)) {
    assert.ok(!input.getAttribute("placeholder"));
  }
  assert.match(view.text(), /Name shown on your reviews/);
  assert.match(view.text(), /Email address/);
  assert.match(view.text(), /Create password/);
});
