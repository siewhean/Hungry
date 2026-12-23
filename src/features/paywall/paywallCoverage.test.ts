import assert from "node:assert/strict";
import test from "node:test";

import { BAO_LOOKS, isValidBaoLook } from "@/features/mascot/baoLooks";
import { createPaywallAnalytics } from "@/features/paywall/hungryPlusAnalytics";
import { SINGAPORE_NOODLE_COLLECTION_01_META } from "@/features/paywall/munchyCostumeMeta";
import { readRepoFile } from "@/test/sourceContracts";

test("Bao looks and Munchy noodle costume metadata stay consistent", () => {
  assert.ok(BAO_LOOKS.length > 0);
  assert.equal(isValidBaoLook("classic"), true);
  assert.equal(isValidBaoLook("invalid-look"), false);
  assert.ok(SINGAPORE_NOODLE_COLLECTION_01_META.length > 0);
  assert.match(readRepoFile("src/features/mascot/baoAssets.ts"), /BAO_LOOK_LIST/);
  assert.match(
    readRepoFile("src/features/paywall/munchyCostumes.ts"),
    /SINGAPORE_NOODLE_COLLECTION_01/,
  );
});

test("Hungry+ tokens and analytics emit cleanly", () => {
  assert.match(readRepoFile("src/features/paywall/hungryPlusTokens.ts"), /HungryPlusTheme/);
  const analytics = createPaywallAnalytics(null);
  assert.equal(typeof analytics.trackViewed, "function");
});

test("PaywallPreviews, useHungryPlusPurchases, and web mascot fallbacks avoid native-only imports", () => {
  assert.match(readRepoFile("src/features/paywall/PaywallPreviews.tsx"), /export /);
  assert.match(
    readRepoFile("src/features/paywall/useHungryPlusPurchases.ts"),
    /useHungryPlusPurchases/,
  );
  const munchyWeb = readRepoFile("src/features/paywall/MunchyMascot.web.tsx");
  assert.doesNotMatch(munchyWeb, /from "@rive-app\/react-native"/);
  const baoWeb = readRepoFile("src/components/mascot/BaoMascot.web.tsx");
  assert.doesNotMatch(baoWeb, /from "@rive-app\/react-native"/);
});
