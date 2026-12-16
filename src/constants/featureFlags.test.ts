import assert from "node:assert/strict";
import test from "node:test";

import { resolveFeatureFlags } from "@/constants/featureFlags";

// Core surfaces that ship in every environment (main's product decisions).
const SHIPPED_SURFACE_FLAGS = [
  "postCreationEnabled",
  "reviewCreationEnabled",
  "mapEnabled",
  "hungryWheelEnabled",
  "favouritesEnabled",
  "portfoliosEnabled",
  "stallAlertsEnabled",
  "sliderOnboardingEnabled",
  // Back with followers (owner ask 2026-11-07): portfolio, follows and the post detail.
  "foodPortfolioEnabled",
  "followConnectionsEnabled",
  "activityEnabled",
] as const;

// Archived surfaces (owner decision 2026-10-24): off everywhere unless a build opts in.
const ARCHIVED_FLAGS = ["socialFeedEnabled", "stallFollowEnabled"] as const;
// Archived until the Food Portfolio brought them back (2026-11-07); `=0` on it still closes them.
const PORTFOLIO_LED_FLAGS = ["activityEnabled", "followConnectionsEnabled"] as const;

// Surfaces that stay out of production (mock-backed or not launch-ready).
const NON_PRODUCTION_FLAGS = [
  "craveEnabled",
  "wheelPartyEnabled",
  "commentsEnabled",
  "oauthProvidersEnabled",
  "gamificationEnabled",
  "collectionsEnabled",
  "storiesEnabled",
  "merchantCentreEnabled",
  "merchantClaimCtaEnabled",
  "prototypeRoutesEnabled",
  "hungryPlusPaywallEnabled",
] as const;

test("production ships main's core surfaces and keeps advanced surfaces closed", () => {
  const flags = resolveFeatureFlags("production", "production", {});

  assert.equal(flags.release01CoreOnly, false);
  for (const flag of SHIPPED_SURFACE_FLAGS) {
    assert.equal(flags[flag], true, `${flag} must ship in production`);
  }
  for (const flag of [...NON_PRODUCTION_FLAGS, ...ARCHIVED_FLAGS]) {
    assert.equal(flags[flag], false, `${flag} must stay out of production`);
  }
});

test("the archived social feed, Activity, Messages and Follow stall are off until a build opts in", () => {
  for (const appEnv of ["development", "staging", "production"] as const) {
    // The Food Portfolio (on outside production) brings follows and Activity back, so it is off here.
    const flags = resolveFeatureFlags(appEnv, "production", {
      EXPO_PUBLIC_ENABLE_FOOD_PORTFOLIO: "0",
    });
    for (const flag of [...ARCHIVED_FLAGS, ...PORTFOLIO_LED_FLAGS]) {
      assert.equal(flags[flag], false, `${flag} is archived in ${appEnv}`);
    }
  }
  const optedIn = resolveFeatureFlags("development", "development", {
    EXPO_PUBLIC_ENABLE_SOCIAL_FEED: "1",
    EXPO_PUBLIC_ENABLE_ACTIVITY: "1",
    EXPO_PUBLIC_ENABLE_FOLLOW_CONNECTIONS: "1",
    EXPO_PUBLIC_ENABLE_STALL_FOLLOW: "1",
  });
  for (const flag of [...ARCHIVED_FLAGS, ...PORTFOLIO_LED_FLAGS]) {
    assert.equal(optedIn[flag], true, `${flag} can be opted back in`);
  }
});

test("development and staging retain the wider implementation surface", () => {
  for (const appEnv of ["development", "staging"] as const) {
    const flags = resolveFeatureFlags(
      appEnv,
      appEnv === "development" ? "development" : "production",
      {},
    );

    assert.equal(flags.release01CoreOnly, false);
    for (const flag of [...SHIPPED_SURFACE_FLAGS, ...NON_PRODUCTION_FLAGS]) {
      assert.equal(flags[flag], true, `${flag} must be available in ${appEnv}`);
    }
    assert.equal(flags.catalogDiagnosticsEnabled, true);
  }
});

test("build profiles can narrow surfaces one at a time and opt into core-only mode", () => {
  const flags = resolveFeatureFlags("staging", "production", {
    EXPO_PUBLIC_ENABLE_MAP: "0",
    EXPO_PUBLIC_ENABLE_REVIEWS: "0",
    EXPO_PUBLIC_RELEASE_01_CORE_ONLY: "1",
  });

  assert.equal(flags.mapEnabled, false);
  assert.equal(flags.reviewCreationEnabled, false);
  assert.equal(flags.postCreationEnabled, true);
  assert.equal(flags.release01CoreOnly, true);
  assert.equal(flags.favouritesEnabled, true);
});

test("catalog diagnostics remain unavailable in public production", () => {
  assert.equal(
    resolveFeatureFlags("development", "development", {}).catalogDiagnosticsEnabled,
    true,
  );
  assert.equal(resolveFeatureFlags("staging", "production", {}).catalogDiagnosticsEnabled, true);
  assert.equal(
    resolveFeatureFlags("production", "production", {}).catalogDiagnosticsEnabled,
    false,
  );
});

test("unknown or missing environments resolve to production outside local development", () => {
  for (const appEnv of [undefined, "qa"]) {
    const flags = resolveFeatureFlags(appEnv, "test", {});

    assert.equal(flags.appEnv, "production");
    for (const flag of NON_PRODUCTION_FLAGS) {
      assert.equal(flags[flag], false, `${flag} must fail closed when the environment is unknown`);
    }
  }
});

test("indoor floorplans stay disabled in every environment until launch gates pass", () => {
  for (const appEnv of ["development", "staging", "production", undefined, "qa"]) {
    assert.equal(resolveFeatureFlags(appEnv, "test", {}).floorplansEnabled, false);
  }
});

test("wheel solo spin ships everywhere; wheel parties and Crave stay out of production", () => {
  const production = resolveFeatureFlags("production", "production", {});
  assert.equal(production.hungryWheelEnabled, true);
  assert.equal(production.wheelPartyEnabled, false);
  assert.equal(production.craveEnabled, false);

  for (const env of ["development", "staging"]) {
    const flags = resolveFeatureFlags(env, "production", {});
    assert.equal(flags.wheelPartyEnabled, true);
    assert.equal(flags.craveEnabled, true);
  }
});

test("AI search (typed text sent to Anthropic) is off in every environment until a build opts in", () => {
  for (const appEnv of ["development", "staging", "production"] as const) {
    assert.equal(resolveFeatureFlags(appEnv, "production", {}).aiSearchEnabled, false);
  }
  const optedIn = resolveFeatureFlags("production", "production", {
    EXPO_PUBLIC_ENABLE_AI_SEARCH: "1",
  });
  assert.equal(optedIn.aiSearchEnabled, true);
});

test("the Food Portfolio is on everywhere and brings back follows and Activity", () => {
  // The owner asked to bring followers and following back (2026-11-07), production included.
  // Home stays Discover: the social feed tab never comes back with it.
  for (const appEnv of ["development", "staging", "production"] as const) {
    const flags = resolveFeatureFlags(appEnv, "production", {});
    assert.equal(flags.foodPortfolioEnabled, true, `on in ${appEnv}`);
    assert.equal(flags.followConnectionsEnabled, true, `follows on in ${appEnv}`);
    assert.equal(flags.activityEnabled, true, `post detail on in ${appEnv}`);
    assert.equal(flags.socialFeedEnabled, false, `Home stays Discover in ${appEnv}`);
  }

  const closed = resolveFeatureFlags("production", "production", {
    EXPO_PUBLIC_ENABLE_FOOD_PORTFOLIO: "0",
  });
  assert.equal(closed.foodPortfolioEnabled, false, "a build can still narrow it");
  assert.equal(closed.followConnectionsEnabled, false);
  assert.equal(closed.activityEnabled, false);

  const optedIn = resolveFeatureFlags("production", "production", {
    EXPO_PUBLIC_ENABLE_FOOD_PORTFOLIO: "1",
  });
  assert.equal(optedIn.foodPortfolioEnabled, true);
  assert.equal(optedIn.followConnectionsEnabled, true);
  assert.equal(optedIn.activityEnabled, true);
  assert.equal(optedIn.socialFeedEnabled, false);

  const narrowed = resolveFeatureFlags("production", "production", {
    EXPO_PUBLIC_ENABLE_FOOD_PORTFOLIO: "1",
    EXPO_PUBLIC_ENABLE_ACTIVITY: "0",
  });
  assert.equal(narrowed.activityEnabled, false, "an explicit 0 still wins");

  const noPosts = resolveFeatureFlags("development", "development", {
    EXPO_PUBLIC_ENABLE_POSTS: "0",
  });
  assert.equal(noPosts.foodPortfolioEnabled, false, "no portfolio without posting");
});

test("the native iOS tab bar defaults on and allows an explicit override", () => {
  assert.equal(resolveFeatureFlags("development", "development", {}).nativeTabBarEnabled, true);
  assert.equal(resolveFeatureFlags("staging", "production", {}).nativeTabBarEnabled, true);
  assert.equal(resolveFeatureFlags("production", "production", {}).nativeTabBarEnabled, true);
  assert.equal(
    resolveFeatureFlags("production", "production", { EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR: "1" })
      .nativeTabBarEnabled,
    true,
  );
  assert.equal(
    resolveFeatureFlags("staging", "production", { EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR: "0" })
      .nativeTabBarEnabled,
    false,
  );
});

test("the native tab bar flag also reads the literal process.env value a packaged build inlines", () => {
  const saved = process.env.EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR;
  try {
    process.env.EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR = "1";
    assert.equal(resolveFeatureFlags("production", "production").nativeTabBarEnabled, true);
    process.env.EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR = "0";
    assert.equal(resolveFeatureFlags("staging", "production").nativeTabBarEnabled, false);
  } finally {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR;
    else process.env.EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR = saved;
  }
});

test("a production build never shows Google on iPhone without Apple (App Store rule 4.8)", () => {
  const optIn = { EXPO_PUBLIC_GOOGLE_ON_IOS_WITHOUT_APPLE: "1" };
  assert.equal(
    resolveFeatureFlags("production", "production", optIn).googleOnIosWithoutApple,
    false,
  );
  assert.equal(resolveFeatureFlags("staging", "production", optIn).googleOnIosWithoutApple, true);
  assert.equal(resolveFeatureFlags("staging", "production", {}).googleOnIosWithoutApple, false);
});

test("Sign in with Apple stays off in production until a build opts in", () => {
  assert.equal(resolveFeatureFlags("production", "production", {}).oauthProvidersEnabled, false);
  assert.equal(
    resolveFeatureFlags("production", "production", { EXPO_PUBLIC_ENABLE_APPLE_SIGN_IN: "1" })
      .oauthProvidersEnabled,
    true,
  );
});

test("the Hungry+ paywall is off in production because no perk ships yet", () => {
  assert.equal(resolveFeatureFlags("production", "production", {}).hungryPlusPaywallEnabled, false);
  assert.equal(resolveFeatureFlags("staging", "production", {}).hungryPlusPaywallEnabled, true);
  assert.equal(
    resolveFeatureFlags("staging", "production", { EXPO_PUBLIC_ENABLE_HUNGRY_PLUS: "0" })
      .hungryPlusPaywallEnabled,
    false,
  );
});
