// How the password reset ends: Continue, Cancel and a link that could not be checked.
// Run with `npm run test:render`.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { EmailCodeEntry } from "@/app/screens/auth/EmailCodeEntry";
import { ForgotPasswordScreen } from "@/app/screens/auth/ForgotPasswordScreen";
import { ResetPasswordScreen } from "@/app/screens/auth/ResetPasswordScreen";
import {
  getHungryService,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { setConfiguredDataSource } from "@/lib/services/supabase/client";
import { useSessionStore } from "@/store/useSessionStore";
import {
  cleanup,
  createFakeNavigation,
  render,
  renderScreen,
  type RenderResult,
} from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import { createElement } from "react";

const mockProvider = getServiceProvider();
let restoreAuth: () => void = () => undefined;
let signOuts = 0;
const realSignOut = useSessionStore.getState().signOut;

beforeEach(async () => {
  signOuts = 0;
  await enterScenario("guest");
  setServiceProvider({ ...mockProvider, mode: "supabase" });
  setConfiguredDataSource("supabase");
  useSessionStore.setState({
    signOut: () => {
      signOuts += 1;
      useSessionStore.setState({ isAuthenticated: false, passwordRecoveryInProgress: false });
    },
  });
});
afterEach(async () => {
  await cleanup();
  restoreAuth();
  restoreAuth = () => undefined;
  useSessionStore.setState({ signOut: realSignOut, passwordRecoveryInProgress: false });
  setServiceProvider(mockProvider);
  setConfiguredDataSource("mock");
});

const inputs = (view: RenderResult) =>
  Array.from(view.container.ownerDocument.querySelectorAll("input")) as HTMLInputElement[];

function stubAuth(stubs: Record<string, unknown>) {
  const auth = getHungryService().auth as unknown as Record<string, unknown>;
  const originals = Object.fromEntries(Object.keys(stubs).map((key) => [key, auth[key]]));
  Object.assign(auth, stubs);
  restoreAuth = () => Object.assign(auth, originals);
}

/** A navigation that keeps the screen's beforeRemove listeners, so a test can remove the screen. */
function removableNavigation() {
  const listeners = new Set<(event: { preventDefault: () => void }) => void>();
  const navigation = createFakeNavigation();
  navigation.addListener = ((name: string, listener: never) => {
    if (name !== "beforeRemove") return () => undefined;
    listeners.add(listener);
    return () => listeners.delete(listener);
  }) as never;
  return {
    navigation,
    /** True when the screen let itself be removed. */
    remove() {
      let prevented = false;
      const event = { preventDefault: () => (prevented = true) };
      for (const listener of [...listeners]) listener(event);
      return !prevented;
    },
  };
}

function deferred() {
  let resolve!: (value?: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, reject, resolve };
}

test("once the new password is saved, the reset screen can be removed without a sign-out", async () => {
  stubAuth({ updatePassword: async () => undefined, signOut: async () => undefined });
  const { navigation, remove } = removableNavigation();
  const view = await renderScreen(ResetPasswordScreen as never, {
    name: "ResetPassword",
    navigation,
    params: { email: "mei@example.sg", recoveryVerified: true },
  });
  await view.type(inputs(view)[0], "a-Strong-passw0rd!");
  await view.press(view.findByText("Update password"));
  await view.settle();
  assert.equal(navigation.calls.at(-1)?.args[0], "ResetPasswordSuccess");
  // Continue on the success screen resets the root, which removes this screen underneath it.
  assert.equal(remove(), true);
  assert.equal(signOuts, 0);
});

test("leaving before the new password is saved still signs out", async () => {
  const { navigation, remove } = removableNavigation();
  await renderScreen(ResetPasswordScreen as never, {
    name: "ResetPassword",
    navigation,
    params: { email: "mei@example.sg", recoveryVerified: true },
  });
  assert.equal(remove(), false);
  assert.equal(signOuts, 1);
});

test("a link that could not be checked offline is not called expired", async () => {
  const cases: [unknown, RegExp][] = [
    [
      Object.assign(new Error("down"), { name: "AuthRetryableFetchError", status: 0 }),
      /connection/,
    ],
    [Object.assign(new Error("slow down"), { status: 429 }), /Too many attempts/],
    [Object.assign(new Error("gone"), { code: "flow_state_expired" }), /has expired/],
    [
      Object.assign(new Error("missing"), { name: "AuthPKCECodeVerifierMissingError" }),
      /on the phone you asked for it on/,
    ],
  ];
  for (const [error, expected] of cases) {
    stubAuth({ exchangeRecoveryCode: async () => Promise.reject(error) });
    const view = await renderScreen(ResetPasswordScreen as never, {
      name: "ResetPassword",
      params: { code: "abc123" },
    });
    const alert = view.container.querySelector('[role="alert"]');
    assert.match(alert?.textContent ?? "", expected);
    const newLink = view.findByText("Send a new link");
    assert.ok(newLink && !alert?.contains(newLink), "the button is beside the alert");
    assert.equal(useSessionStore.getState().passwordRecoveryInProgress, false);
    await view.unmount();
    restoreAuth();
  }
});

test("Cancel while the link is being checked ends the sign-in the link then makes", async () => {
  const exchange = deferred();
  stubAuth({ exchangeRecoveryCode: () => exchange.promise });
  const view = await renderScreen(ResetPasswordScreen as never, {
    name: "ResetPassword",
    params: { code: "abc123" },
  });
  await view.press(view.findByText("Back to sign in"));
  assert.equal(signOuts, 0);
  // The auth listener has already let the person in by the time the exchange answers.
  useSessionStore.setState({ isAuthenticated: true, authenticatedUserId: "user-1" });
  exchange.resolve();
  await view.settle();
  assert.equal(signOuts, 1);
  assert.equal(useSessionStore.getState().passwordRecoveryInProgress, false);
});

test("a signed-in person who opens their own reset link stays signed in on Cancel", async () => {
  useSessionStore.setState({ isAuthenticated: true, authenticatedUserId: "user-1" });
  stubAuth({ exchangeRecoveryCode: async () => undefined });
  const { navigation, remove } = removableNavigation();
  const view = await renderScreen(ResetPasswordScreen as never, {
    name: "ResetPassword",
    navigation,
    params: { code: "abc123" },
  });
  await view.press(view.findByText("Cancel"));
  assert.deepEqual(navigation.calls.at(-1), { method: "goBack", args: [] });
  assert.equal(remove(), true);
  assert.equal(signOuts, 0);
});

test("a reset link for another account still signs out on Cancel", async () => {
  useSessionStore.setState({ isAuthenticated: true, authenticatedUserId: "user-1" });
  stubAuth({
    exchangeRecoveryCode: async () =>
      useSessionStore.setState({ isAuthenticated: true, authenticatedUserId: "user-2" }),
  });
  const view = await renderScreen(ResetPasswordScreen as never, {
    name: "ResetPassword",
    params: { code: "abc123" },
  });
  await view.press(view.findByText("Cancel"));
  assert.equal(signOuts, 1);
  assert.deepEqual(view.navigation.calls.at(-1), { method: "navigate", args: ["Login"] });
});

test("a signed-in person can read why their link failed, and goes back from there", async () => {
  useSessionStore.setState({ isAuthenticated: true, authenticatedUserId: "user-1" });
  stubAuth({
    exchangeRecoveryCode: async () => {
      throw Object.assign(new Error("gone"), { code: "flow_state_expired" });
    },
  });
  const view = await renderScreen(ResetPasswordScreen as never, {
    name: "ResetPassword",
    params: { code: "abc123" },
  });
  assert.match(view.text(), /has expired/);
  assert.equal(useSessionStore.getState().passwordRecoveryInProgress, true);
  await view.press(view.findByText("Send a new link"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, ["ForgotPassword", { fromSignedIn: true }]);
  await view.press(view.findByText("Back"));
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
  await view.unmount();
  assert.equal(useSessionStore.getState().passwordRecoveryInProgress, false);
});

test("Forgot password keeps the address while its code is checked", async () => {
  const check = deferred();
  stubAuth({ forgotPassword: async () => undefined, verifyEmailCode: () => check.promise });
  const view = await renderScreen(ForgotPasswordScreen as never, {
    name: "ForgotPassword",
    params: { email: "mei@example.sg" },
  });
  await view.press(view.findByText("Send reset link"));
  await view.type(inputs(view)[0], "12345678");
  await view.press(view.findByLabel("Use a different email"));
  await view.press(view.findByLabel("Back to sign in"));
  assert.match(view.text(), /mei@example\.sg/);
  assert.deepEqual(view.navigation.calls, []);

  check.reject(Object.assign(new Error("wrong"), { code: "otp_expired" }));
  await view.settle();
  await view.press(view.findByLabel("Use a different email"));
  assert.match(view.text(), /Send reset link/);
});

test("the sign-in code step keeps the address while its code is checked", async () => {
  const check = deferred();
  stubAuth({ signInWithEmailCode: async () => undefined, verifyEmailCode: () => check.promise });
  const view = await render(
    createElement(EmailCodeEntry, {
      screen: "login",
      askName: false,
      initialEmail: "mei@example.sg",
      onSignedIn: () => undefined,
    }),
  );
  await view.press(view.findByText("Email me a code"));
  await view.type(inputs(view)[0], "12345678");
  await view.press(view.findByLabel(/^Wrong email/));
  assert.match(view.text(), /mei@example\.sg/);
  check.reject(Object.assign(new Error("wrong"), { code: "otp_expired" }));
  await view.settle();
  await view.press(view.findByLabel(/^Wrong email/));
  assert.ok(view.findByText("Email me a code"));
});
