export type AppEnvironment = "development" | "staging" | "production";

type FeatureFlagEnv = Record<string, string | undefined>;

function resolveAppEnvironment(
  value: string | undefined,
  nodeEnv = process.env.NODE_ENV,
): AppEnvironment {
  if (value === "staging") return "staging";
  if (value === "production") return "production";
  if (value === "development") return "development";
  return nodeEnv === "development" ? "development" : "production";
}

function enabled(env: FeatureFlagEnv, key: string): boolean {
  return env[key]?.trim() === "1";
}

/**
 * Surface flags keep the Release 0.1 per-surface gating mechanism, but their
 * default values follow main's product decisions. A build profile may still
 * narrow a surface explicitly with `EXPO_PUBLIC_ENABLE_*=0` (for example the
 * internal-alpha EAS profile, which also sets `EXPO_PUBLIC_RELEASE_01_CORE_ONLY=1`)
 * or widen it with `=1`.
 */
export function resolveFeatureFlags(
  appEnvRaw = process.env.EXPO_PUBLIC_APP_ENV,
  nodeEnv = process.env.NODE_ENV,
  env: FeatureFlagEnv = process.env,
) {
  const appEnv = resolveAppEnvironment(appEnvRaw?.trim().toLowerCase(), nodeEnv);
  const prototypeRoutesEnabled = appEnv !== "production";
  const nonProductionSurfaceEnabled = prototypeRoutesEnabled;
  // Expo inlines only a literal `process.env.EXPO_PUBLIC_X` in a packaged build, so a flag that a
  // build profile switches reads its value this way too (`literal`), not only through `env[key]`.
  const surface = (key: string, defaultValue: boolean, literal?: string) => {
    const value = (env[key] ?? (env === process.env ? literal : undefined))?.trim();
    if (value === "1") return true;
    if (value === "0") return false;
    return defaultValue;
  };

  // Archived (owner decision 2026-10-24): the social posts feed is off by default (its screen
  // is gone; Messages were removed entirely).
  const socialFeedEnabled = surface("EXPO_PUBLIC_ENABLE_SOCIAL_FEED", false);
  const postCreationEnabled = surface("EXPO_PUBLIC_ENABLE_POSTS", true);
  const reviewCreationEnabled = surface("EXPO_PUBLIC_ENABLE_REVIEWS", true);
  // Food Portfolio (owner plan approved 2026-11-07): a profile shows the dishes a person posted,
  // their top three and the stalls they posted from; Profile gets a Following feed and dish and
  // stall pages get "Post a dish". On in every environment since the owner asked to bring
  // followers back (2026-11-07); a build can still narrow it with EXPO_PUBLIC_ENABLE_FOOD_PORTFOLIO=0.
  // It brings back follows and the post detail (Activity), which an explicit `=0` on either still
  // turns off. Home stays Discover (socialFeedEnabled).
  const foodPortfolioEnabled =
    postCreationEnabled && surface("EXPO_PUBLIC_ENABLE_FOOD_PORTFOLIO", true);
  const activityEnabled = surface("EXPO_PUBLIC_ENABLE_ACTIVITY", foodPortfolioEnabled);
  // The Followers and Following counts and lists on profiles (archived 2026-10-31, back with the
  // Food Portfolio 2026-11-07). `=0` turns them off again.
  const followConnectionsEnabled = surface(
    "EXPO_PUBLIC_ENABLE_FOLLOW_CONNECTIONS",
    foodPortfolioEnabled,
  );
  const mapEnabled = surface("EXPO_PUBLIC_ENABLE_MAP", true);
  // Wheel solo spin ships everywhere. Group parties are an in-memory mock (a /join
  // link can't reach another phone), so hosting/joining stays out of production.
  const hungryWheelEnabled = surface("EXPO_PUBLIC_ENABLE_WHEEL", true);
  // Crave is only reachable from merchant mode today, so keep it out of production.
  const craveEnabled = surface("EXPO_PUBLIC_ENABLE_CRAVE", nonProductionSurfaceEnabled);
  // Mood search (typed text sent to Anthropic) is not in the search screen yet. Off hides its
  // "AI search" switch in Settings; the build that wires mood search turns it on.
  const aiSearchEnabled = surface("EXPO_PUBLIC_ENABLE_AI_SEARCH", false);

  // The slider onboarding (Cloey-style, 22 screens) replaces the original first-run flow on every
  // surface. Set EXPO_PUBLIC_ENABLE_SLIDER_ONBOARDING=0 to fall back to the original flow.
  const sliderOnboardingEnabled = surface("EXPO_PUBLIC_ENABLE_SLIDER_ONBOARDING", true);

  const appleSignInOptIn = surface(
    "EXPO_PUBLIC_ENABLE_APPLE_SIGN_IN",
    false,
    process.env.EXPO_PUBLIC_ENABLE_APPLE_SIGN_IN,
  );

  return {
    appEnv,
    // Narrow Release 0.1 core-only surface (read-only detail, release profile,
    // no tab swipe). Off by default to follow main; a build profile opts in.
    release01CoreOnly: enabled(env, "EXPO_PUBLIC_RELEASE_01_CORE_ONLY"),
    socialFeedEnabled,
    postCreationEnabled,
    foodPortfolioEnabled,
    reviewCreationEnabled,
    activityEnabled,
    followConnectionsEnabled,
    mapEnabled,
    hungryWheelEnabled,
    craveEnabled,
    sliderOnboardingEnabled,
    aiSearchEnabled,
    wheelPartyEnabled: hungryWheelEnabled && nonProductionSurfaceEnabled,
    // Favourites are MVP scope: on in every environment. Writes are authenticated
    // and surface server success/failure.
    favouritesEnabled: true,
    notificationsEnabled: false,
    catalogDiagnosticsEnabled: appEnv !== "production",
    mockMapboxEnabled: enabled(env, "EXPO_PUBLIC_MOCK_MAPBOX_ENABLED"),
    commentsEnabled: nonProductionSurfaceEnabled,
    // Sign in with Apple (shown with Google, App Store rule 4.8). Off in production until the
    // Supabase Apple provider is configured; a release build opts in with
    // EXPO_PUBLIC_ENABLE_APPLE_SIGN_IN=1.
    oauthProvidersEnabled: nonProductionSurfaceEnabled || appleSignInOptIn,
    // Google sign-in. Production opts in with EXPO_PUBLIC_ENABLE_GOOGLE_SIGN_IN=1 once the Google
    // provider is configured in Supabase; iPhone shows it only alongside Sign in with Apple
    // (App Store rule 4.8), whatever this says (authProviders.ts).
    googleSignInEnabled: surface(
      "EXPO_PUBLIC_ENABLE_GOOGLE_SIGN_IN",
      nonProductionSurfaceEnabled,
      process.env.EXPO_PUBLIC_ENABLE_GOOGLE_SIGN_IN,
    ),
    // Testing builds only (owner decision 2026-12-16): lets an iPhone show Google without Apple.
    // Set it on the build command, never in an env file. A production build ignores it, so an
    // App Store release can never offer Google without Sign in with Apple (rule 4.8).
    googleOnIosWithoutApple:
      appEnv !== "production" &&
      surface(
        "EXPO_PUBLIC_GOOGLE_ON_IOS_WITHOUT_APPLE",
        false,
        process.env.EXPO_PUBLIC_GOOGLE_ON_IOS_WITHOUT_APPLE,
      ),
    // The Hungry+ paywall and its Settings row. No Hungry+ perk ships yet, so it stays out of
    // production; a build opts in with EXPO_PUBLIC_ENABLE_HUNGRY_PLUS=1 once perks and store
    // products are live.
    hungryPlusPaywallEnabled: surface(
      "EXPO_PUBLIC_ENABLE_HUNGRY_PLUS",
      nonProductionSurfaceEnabled,
      process.env.EXPO_PUBLIC_ENABLE_HUNGRY_PLUS,
    ),
    floorplansEnabled: false,
    gamificationEnabled: nonProductionSurfaceEnabled,
    // The Hungry Passport (stamps for the stalls you have tried) shows on Profile in every
    // environment; FoodCred, missions and points stay behind gamificationEnabled.
    passportEnabled: true,
    collectionsEnabled: nonProductionSurfaceEnabled,
    // Hungry Portfolios (user lists) and their public share links ship in production.
    portfoliosEnabled: true,
    // Opt-in push alerts when a followed stall's merchant changes its menu.
    stallAlertsEnabled: true,
    // Following a stall is off for now (owner decision 2026-10-31): no Follow button, Followed
    // stalls list or menu-change alert switch. The stall_follows table and code stay, so a build
    // can bring it back with `EXPO_PUBLIC_ENABLE_STALL_FOLLOW=1`.
    stallFollowEnabled: surface("EXPO_PUBLIC_ENABLE_STALL_FOLLOW", false),
    storiesEnabled: nonProductionSurfaceEnabled,
    merchantClaimCtaEnabled: nonProductionSurfaceEnabled,
    merchantCentreEnabled: nonProductionSurfaceEnabled,
    // iOS uses the system tab bar with edge swipes. Android and web keep the custom tab bar.
    nativeTabBarEnabled: surface(
      "EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR",
      true,
      process.env.EXPO_PUBLIC_ENABLE_NATIVE_TAB_BAR,
    ),
    prototypeRoutesEnabled,
  } as const;
}

export const FEATURE_FLAGS = resolveFeatureFlags();
