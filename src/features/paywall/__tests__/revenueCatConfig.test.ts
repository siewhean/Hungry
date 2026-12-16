import assert from "node:assert/strict";
import test from "node:test";

import { resolveRevenueCatApiKey, shouldConfigureRevenueCat } from "../revenueCatConfig";

const keys = { ios: " appl_test ", android: "goog_test" };

test("each platform uses its own RevenueCat key; web has none", () => {
  assert.equal(resolveRevenueCatApiKey("ios", keys), "appl_test");
  assert.equal(resolveRevenueCatApiKey("android", keys), "goog_test");
  assert.equal(resolveRevenueCatApiKey("web", keys), null);
  assert.equal(resolveRevenueCatApiKey("ios", { android: "goog_test" }), null);
  assert.equal(resolveRevenueCatApiKey("ios", { ios: "   " }), null);
});

test("RevenueCat is configured only on a native build with a key, never in Expo Go or on web", () => {
  const native = { executionEnvironment: "standalone", apiKey: "appl_test" };
  assert.equal(shouldConfigureRevenueCat({ platform: "ios", ...native }), true);
  assert.equal(shouldConfigureRevenueCat({ platform: "android", ...native }), true);
  assert.equal(
    shouldConfigureRevenueCat({ platform: "ios", executionEnvironment: "bare", apiKey: "k" }),
    true,
  );
  assert.equal(shouldConfigureRevenueCat({ platform: "web", ...native }), false);
  assert.equal(
    shouldConfigureRevenueCat({
      platform: "ios",
      executionEnvironment: "storeClient",
      apiKey: "k",
    }),
    false,
  );
  assert.equal(shouldConfigureRevenueCat({ platform: "ios", ...native, apiKey: null }), false);
});
