import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (file: string) => readFileSync(file, "utf8");
const paywall = read("src/features/paywall/HungryPlusPaywall.tsx");
const hook = read("src/features/paywall/useHungryPlusPurchases.ts");
const route = read("src/app/screens/paywall/HungryPlusPaywallRouteScreen.tsx");
const settings = read("src/app/screens/profile/SettingsScreen.tsx");

test("RevenueCat is configured at app start and the hook never calls it unconfigured", () => {
  assert.match(read("App.tsx"), /configureRevenueCat\(\);/);
  const config = read("src/features/paywall/revenueCat.ts");
  assert.match(config, /Purchases\.configure\(\{ apiKey \}\)/);
  assert.match(config, /process\.env|readRevenueCatKeysFromEnv/);
  assert.match(hook, /const storeConfigured = enabled && isRevenueCatConfigured\(\)/);
  assert.match(hook, /if \(!storeConfigured\) return;/);
  // People never see a raw SDK or developer message.
  assert.doesNotMatch(hook, /err(or)?\.message/);
  assert.doesNotMatch(hook, /App Store Connect|Play Console|RevenueCat offerings/);
});

test("beta mode sells nothing: no store calls and a non-billing button", () => {
  assert.match(paywall, /useHungryPlusPurchases\(\{ enabled: billingLive \}\)/);
  assert.match(paywall, /if \(!billingLive \|\| isBusy \|\| !isStoreReady\) return;/);
  assert.match(paywall, /label="Back to Hungry"[\s\S]{0,200}onPress=\{handleDismiss\}/);
  assert.doesNotMatch(paywall, /Free during beta|Try Hungry Plus free|7-day|7 days free/i);
});

test("the paywall advertises no perk that does not ship", () => {
  assert.equal(existsSync("src/features/paywall/PaywallPreviews.tsx"), false);
  assert.doesNotMatch(paywall, /Widgets|Tingkat|crate|7 AM|monthly Munchy outfits/i);
  assert.doesNotMatch(settings, /Widgets, adaptive taste decks, and daily Tingkat crates/);
  assert.doesNotMatch(paywall + route, /Hungry Plus\b/);
});

test("the paywall and its Settings row are behind a flag that is off in production", () => {
  assert.match(route, /FEATURE_FLAGS\.hungryPlusPaywallEnabled/);
  assert.match(route, /if \(!enabled\) return null;/);
  assert.match(
    settings,
    /FEATURE_FLAGS\.hungryPlusPaywallEnabled \? \([\s\S]{0,500}"HungryPlusPaywall"/,
  );
});

test("purchase and restore cannot overlap or double-fire, and members are not sold to again", () => {
  assert.match(hook, /if \(busyRef\.current\) return \{ success: false, ignored: true \};/);
  assert.match(hook, /if \(busyRef\.current\) return \{ status: "ignored" \};/);
  assert.match(hook, /PAYMENT_PENDING_ERROR/);
  assert.match(hook, /checkTrialOrIntroductoryPriceEligibility/);
  assert.match(paywall, /const showPricing = billingLive && !hasHungryPlus;/);
  assert.match(paywall, /onSubscribed\?\.\(outcome\.planId\)/);
  assert.match(paywall, /getRenewalTerms\(selectedPlan\)/);
});

test("plan cards are radios with a checked state, and footer links are 44pt targets", () => {
  assert.match(
    paywall,
    /accessibilityRole="radio"\s+accessibilityState=\{\{ checked: selected \}\}/,
  );
  assert.match(paywall, /accessibilityRole="radiogroup"/);
  assert.match(paywall, /footerLinkTarget: \{\s+minHeight: 44,/);
  assert.match(paywall, /primaryCta: \{[\s\S]{0,80}minHeight: 56/);
});
