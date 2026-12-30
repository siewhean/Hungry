import assert from "node:assert/strict";
import test from "node:test";

import { getEnabledAuthProviders } from "@/app/screens/auth/authProviders";
import { resolveFeatureFlags } from "@/constants/featureFlags";

const flags = (oauthProvidersEnabled: boolean, googleSignInEnabled: boolean) => ({
  oauthProvidersEnabled,
  googleSignInEnabled,
});

test("no provider shows until its flag is on", () => {
  assert.deepEqual(getEnabledAuthProviders("android", flags(false, false)), []);
  assert.deepEqual(getEnabledAuthProviders("web", flags(false, false)), []);
});

test("Google shows on Android and web when its flag is on", () => {
  assert.deepEqual(getEnabledAuthProviders("android", flags(false, true)), ["google"]);
  assert.deepEqual(getEnabledAuthProviders("web", flags(false, true)), ["google"]);
});

test("iPhone offers Google only next to Apple (App Store rule 4.8)", () => {
  assert.deepEqual(getEnabledAuthProviders("ios", flags(false, true)), []);
  assert.deepEqual(getEnabledAuthProviders("ios", flags(true, false)), ["apple"]);
  assert.deepEqual(getEnabledAuthProviders("ios", flags(true, true)), ["apple", "google"]);
});

test("Apple follows the provider flag and is listed first", () => {
  assert.deepEqual(getEnabledAuthProviders("android", flags(true, true)), ["apple", "google"]);
});

test("a testing build can show Google on iPhone without Apple", () => {
  assert.deepEqual(
    getEnabledAuthProviders("ios", { ...flags(false, true), googleOnIosWithoutApple: true }),
    ["google"],
  );
  assert.deepEqual(
    getEnabledAuthProviders("ios", { ...flags(false, false), googleOnIosWithoutApple: true }),
    [],
  );
});

test("a production build offers no Google on iPhone until Apple is on, even with the testing override", () => {
  const production = resolveFeatureFlags("production", "production", {
    EXPO_PUBLIC_ENABLE_GOOGLE_SIGN_IN: "1",
    EXPO_PUBLIC_GOOGLE_ON_IOS_WITHOUT_APPLE: "1",
  });
  assert.deepEqual(getEnabledAuthProviders("ios", production), []);
  assert.deepEqual(getEnabledAuthProviders("android", production), ["google"]);

  const withApple = resolveFeatureFlags("production", "production", {
    EXPO_PUBLIC_ENABLE_GOOGLE_SIGN_IN: "1",
    EXPO_PUBLIC_ENABLE_APPLE_SIGN_IN: "1",
  });
  assert.deepEqual(getEnabledAuthProviders("ios", withApple), ["apple", "google"]);
});
