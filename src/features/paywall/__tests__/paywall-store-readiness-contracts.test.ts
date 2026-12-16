import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The redesigned Hungry+ paywall keeps its own look; these checks pin only the store safety rules.
const read = (file: string) => readFileSync(file, "utf8");
const paywall = read("src/features/paywall/HungryPlusPaywall.tsx");
const hook = read("src/features/paywall/useHungryPlusPurchases.ts");
const route = read("src/app/screens/paywall/HungryPlusPaywallRouteScreen.tsx");
const settings = read("src/app/screens/profile/SettingsScreen.tsx");
const profileHome = read("src/app/screens/profile/ProfileHomeScreen.tsx");
const tabs = read("src/app/navigation/SwipeableTabNavigator.tsx");

test("RevenueCat is configured once, at app start or on first use, through one module", () => {
  assert.match(read("App.tsx"), /configureRevenueCat\(\);/);
  assert.match(read("src/features/paywall/revenueCat.ts"), /Purchases\.configure\(\{ apiKey \}\)/);
  assert.match(hook, /isRevenueCatConfigured\(\) \|\| configureRevenueCat\(\)/);
  assert.doesNotMatch(hook, /Purchases\.configure\(/);
});

test("people never see a raw store or developer message", () => {
  assert.doesNotMatch(hook, /err(or)?\.message/);
  assert.doesNotMatch(hook, /App Store Connect|Play Console|RevenueCat offerings/);
  assert.match(hook, /HUNGRY_PLUS_FRIENDLY_ERRORS/);
});

test("during the beta the store is never asked, even when a package exists", () => {
  const purchase = hook.slice(hook.indexOf("const purchasePlan"));
  const beta = purchase.indexOf("if (isBetaMode)");
  const storeLookup = purchase.indexOf("packagesRef.current.get");
  assert.ok(beta > 0 && storeLookup > beta, "the beta check comes before any store package");
});

test("purchase and restore cannot overlap or double-fire", () => {
  assert.match(hook, /if \(busyRef\.current\) return \{ success: false, cancelled: true \};/);
  assert.match(hook, /if \(busyRef\.current\) return false;/);
});

test("outside the beta the paywall shows renewal terms and never promises a free trial", () => {
  assert.match(paywall, /getRenewalTerms\(selectedPlan\)/);
  assert.match(paywall, /getPurchaseButtonLabel\(selectedPlan\)/);
  assert.doesNotMatch(paywall, /Start 7-Day Free Trial|"Start Free Trial"/);
  // Outside the beta the price lines come from the store, never a hard-coded trial.
  assert.doesNotMatch(paywall, /7 days free|after trial\./);
  assert.match(paywall, /getPlanPriceLine\(selectedPlan\)/);
  assert.match(paywall, /selectedPlan\.id !== "lifetime"/);
});

test("the paywall, its Settings row and quick sheet are behind a flag that is off in production", () => {
  assert.match(route, /FEATURE_FLAGS\.hungryPlusPaywallEnabled/);
  assert.match(route, /if \(!paywallEnabled\) return null;/);
  assert.match(settings, /FEATURE_FLAGS\.hungryPlusPaywallEnabled \? \(/);
  assert.match(settings, /visible=\{FEATURE_FLAGS\.hungryPlusPaywallEnabled && quickPlusVisible\}/);
  assert.doesNotMatch(settings, /Widgets, adaptive taste decks, and daily Tingkat crates/);
});

test("footer links are 44pt targets", () => {
  assert.match(paywall, /footerLinkBtn: \{\s+minHeight: 44,/);
});

test("Profile's PLUS pill, Hungry+ tile and quick sheet, and the tab tour are off in production", () => {
  assert.match(
    profileHome,
    /FEATURE_FLAGS\.hungryPlusPaywallEnabled \? \(\s+<PressableScale[\s\S]{0,200}Explore Hungry\+/,
  );
  assert.match(
    profileHome,
    /FEATURE_FLAGS\.hungryPlusPaywallEnabled \? \(\s+<HeroBentoStatCard\s+title="HUNGRY\+"/,
  );
  assert.match(
    profileHome,
    /visible=\{FEATURE_FLAGS\.hungryPlusPaywallEnabled && quickPlusVisible\}/,
  );
  assert.match(
    tabs,
    /FEATURE_FLAGS\.hungryPlusPaywallEnabled \? <HungryPlusTourOverlay \/> : null/,
  );
});
