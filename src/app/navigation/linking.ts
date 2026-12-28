import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { WEB_BASE_URL } from "@/constants/links";
import { isValidProfileHandle, normalizeProfileHandle } from "@/lib/services/profileHandle";
import { parseFilterIds } from "@/features/search/browseFilters";
import { MERCHANT_LINK_SCREENS } from "@/features/merchant/merchantDeepLinks";
import { parseShareSource, rememberShareAttribution } from "@/features/share/shareAttribution";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { sanitizeSearchQuery } from "@/lib/security/inputSanitization";

const SAFE_DEEP_LINK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SAFE_JOIN_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export interface LinkingAuthState {
  isAuthReady: boolean;
  isAuthenticated: boolean;
  isGuestBrowsing?: boolean;
  hasCompletedOnboarding?: boolean;
  /** Onboarding is done on the device but waits for the account step (OnboardingAuth). */
  onboardingCompletionPending?: boolean;
  /** Welcome's "Sign in" was tapped and nobody has signed in yet: signed-out links open Login. */
  returningAccountIntent?: boolean;
  /** Called with the route a signed-out user was sent to onboarding/Login from. */
  onAuthRedirect?: (route: LinkingRoute) => void;
}

export interface LinkingRoute {
  name: string;
  params?: Record<string, unknown>;
}

interface LinkingState {
  index?: number;
  routes: LinkingRoute[];
}

function isSafeDeepLinkId(value: unknown): value is string {
  return typeof value === "string" && SAFE_DEEP_LINK_ID_PATTERN.test(value);
}

function isSafeJoinCode(value: unknown): value is string {
  return typeof value === "string" && SAFE_JOIN_CODE_PATTERN.test(value);
}

function sanitizeRouteParams(name: string, params: unknown): Record<string, unknown> | undefined {
  const next =
    params && typeof params === "object" ? { ...(params as Record<string, unknown>) } : {};

  if (name === "DishDetail" && !isSafeDeepLinkId(next.dishId ?? next.id)) {
    return undefined;
  }

  if (name === "StallDetail" && !isSafeDeepLinkId(next.venueId ?? next.id)) {
    return undefined;
  }

  if (name === "ActivityPostDetail" && !isSafeDeepLinkId(next.postId)) {
    return undefined;
  }

  if (
    name === "HandleLink" &&
    (typeof next.handle !== "string" || !isValidProfileHandle(next.handle))
  ) {
    return undefined;
  }
  if (name === "ReviewDetail" && !isSafeDeepLinkId(next.reviewId)) {
    return undefined;
  }
  if (name === "PortfolioPublicView" && !isSafeDeepLinkId(next.portfolioId)) {
    return undefined;
  }

  if (name === "UserProfile" && !isSafeDeepLinkId(next.authorId)) {
    return undefined;
  }

  if (name === "UserFollowers" && !isSafeDeepLinkId(next.userId)) {
    return undefined;
  }

  if (name === "FoodRanking" && !isSafeDeepLinkId(next.userId)) {
    return undefined;
  }

  if (name === "PlacePeople") {
    const venueOk = next.venueId === undefined || isSafeDeepLinkId(next.venueId);
    const dishOk = next.dishId === undefined || isSafeDeepLinkId(next.dishId);
    // Exactly one of the two.
    if (!venueOk || !dishOk || (next.venueId === undefined) === (next.dishId === undefined)) {
      return undefined;
    }
  }

  if (name === "WheelStack") {
    // The join code rides on the nested WheelHome route, which is where WheelHome reads it.
    const nested =
      next.params && typeof next.params === "object"
        ? (next.params as Record<string, unknown>)
        : undefined;
    const code = nested?.code ?? next.code;
    if (code !== undefined && !isSafeJoinCode(code)) {
      return undefined;
    }
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

function decodePathSegment(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export type AuthCallbackError = "expired" | "invalid";

/**
 * Reads the Supabase PKCE callback params (`?code=` or `?error=&error_code=`)
 * from a deep-link path. Supabase may put errors in the query or the fragment.
 * Only a safe opaque code and a coarse error kind are forwarded to screens.
 */
export function parseAuthCallbackParams(rawPath: string): {
  code?: string;
  error?: AuthCallbackError;
} {
  const [beforeHash, hash = ""] = rawPath.split("#");
  const queryIndex = beforeHash.indexOf("?");
  const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : "";
  const queryParams = new URLSearchParams(query);
  const hashParams = new URLSearchParams(hash);
  const read = (key: string) => queryParams.get(key) ?? hashParams.get(key) ?? undefined;

  const errorValue = read("error");
  const errorCode = read("error_code");
  if (errorValue || errorCode) {
    return { error: errorCode === "otp_expired" ? "expired" : "invalid" };
  }

  const code = read("code");
  if (code === undefined) return {};
  return isSafeDeepLinkId(code) ? { code } : { error: "invalid" };
}

/**
 * With double confirmation of an email change, the first of the two links GoTrue sends
 * returns without a code but with "Confirmation link accepted. Please proceed to confirm
 * link sent to the other email". That is progress, not a failure.
 */
export function isPartialEmailChangeConfirmation(rawPath: string): boolean {
  const [beforeHash, hash = ""] = rawPath.split("#");
  const queryIndex = beforeHash.indexOf("?");
  const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : "";
  const message =
    new URLSearchParams(query).get("message") ?? new URLSearchParams(hash).get("message");
  return typeof message === "string" && /confirmation link accepted/i.test(message);
}

function createState(name: string, params?: Record<string, unknown>): LinkingState {
  return { routes: [params && Object.keys(params).length > 0 ? { name, params } : { name }] };
}

// Shared content links open on top of Home, so a cold start has a Back button
// (AppHeader shows Back only when navigation.canGoBack()).
function createStateOverHome(name: string, params?: Record<string, unknown>): LinkingState {
  const [target] = createState(name, params).routes;
  return { index: 1, routes: [{ name: "MainTabs", params: { screen: "Home" } }, target] };
}

// `pop` makes the nested AuthStack navigate back to an existing Login/SignUp
// screen instead of pushing a duplicate on every auth deep link.
function createAuthState(screen: string, params?: Record<string, unknown>): LinkingState {
  return createState("AuthStack", params ? { screen, params, pop: true } : { screen, pop: true });
}

function buildStateFromPath(rawPath: string): LinkingState | undefined {
  const [pathWithoutHash] = rawPath.split("#");
  const [pathname] = pathWithoutHash.split("?");
  const path = pathname.replace(/^\/+|\/+$/g, "");
  const parts = path.split("/").filter(Boolean);

  if (path === "login") return createAuthState("Login");
  if (path === "signup") return createAuthState("SignUp");
  if (path === "forgot-password") return createAuthState("ForgotPassword");
  // auth/callback is the pre-split password-reset path, kept for old emails.
  if (path === "auth/reset" || path === "auth/callback") {
    const callback = parseAuthCallbackParams(rawPath);
    return createAuthState(
      "ResetPassword",
      Object.keys(callback).length > 0 ? callback : undefined,
    );
  }
  if (path === "auth/confirm") {
    const callback = parseAuthCallbackParams(rawPath);
    return createAuthState(
      "EmailVerification",
      Object.keys(callback).length > 0 ? callback : undefined,
    );
  }
  // The confirmation link of a sign-in email change (the user is already signed in).
  // It has its own path so it never runs the sign-up path ("Email verified. Welcome").
  if (path === "auth/email-change") {
    const { code } = parseAuthCallbackParams(rawPath);
    if (code) return createAuthState("EmailChange", { code });
    return createAuthState(
      "EmailChange",
      isPartialEmailChangeConfirmation(rawPath) ? { otherLinkPending: true } : undefined,
    );
  }
  // OAuth returns are consumed by WebBrowser.openAuthSessionAsync.
  if (path === "auth/oauth") return undefined;
  // Weekly picks push opens https://usehungry.com/home.
  if ((parts[0] === "u" || parts[0] === "i") && parts.length === 2) {
    const decoded = decodePathSegment(parts[1]);
    const handle = decoded ? normalizeProfileHandle(decoded) : "";
    return isValidProfileHandle(handle)
      ? createStateOverHome("HandleLink", { handle, ...(parts[0] === "i" ? { invite: true } : {}) })
      : undefined;
  }
  if (path === "reviews" && FEATURE_FLAGS.reviewCreationEnabled) {
    return createStateOverHome("Reviews");
  }
  if (path === "saved" && FEATURE_FLAGS.favouritesEnabled) {
    return createState("MainTabs", { screen: "Saved" });
  }
  if (path === "home") return createState("MainTabs", { screen: "Home" });
  // Old /catalog/:kind/:id links open the dish or stall page: catalog ids are the same ids.
  if (parts[0] === "catalog") {
    const id = decodePathSegment(parts[2]);
    if (!id) return undefined;
    if (parts[1] === "dish") {
      return createStateOverHome("DishDetail", { dishId: id, source: "deep_link" });
    }
    return parts[1] === "venue" ? createStateOverHome("StallDetail", { venueId: id }) : undefined;
  }
  // Lunch and dinner suggestion pushes open https://usehungry.com/decide.
  if (path === "decide") return createStateOverHome("DecideForMeResult", { surface: "push" });
  if (parts[0] === "dish") {
    const dishId = decodePathSegment(parts[1]);
    if (!dishId) return undefined;
    return createStateOverHome("DishDetail", { dishId, source: "deep_link" });
  }
  if (parts[0] === "venue" || parts[0] === "stall") {
    const venueId = decodePathSegment(parts[1]);
    if (!venueId) return undefined;
    return createStateOverHome("StallDetail", { venueId });
  }
  // Shared reviews: https://usehungry.com/review/:id
  if (FEATURE_FLAGS.reviewCreationEnabled && parts[0] === "review") {
    const reviewId = decodePathSegment(parts[1]);
    return reviewId ? createStateOverHome("ReviewDetail", { reviewId }) : undefined;
  }
  // The post composer, named for what it does. /order is the older name, kept as an alias.
  if (FEATURE_FLAGS.postCreationEnabled && (path === "post" || path === "order")) {
    return createState("Post", parseOrderDeepLinkQuery(rawPath));
  }
  if (FEATURE_FLAGS.activityEnabled && parts[0] === "post") {
    const postId = decodePathSegment(parts[1]);
    return postId ? createStateOverHome("ActivityPostDetail", { postId }) : undefined;
  }
  // Shared profiles: https://usehungry.com/user/:id (the screen loads the public name).
  // /user/:id/people opens their People screen; /user/:id/portfolio is their food ranking, with
  // ?food=laksa for one food.
  if (parts[0] === "user") {
    const authorId = decodePathSegment(parts[1]);
    if (!authorId) return undefined;
    if (parts[2] === "people" && FEATURE_FLAGS.foodPortfolioEnabled) {
      return createStateOverHome("UserFollowers", { userId: authorId });
    }
    if (parts[2] === "portfolio" && FEATURE_FLAGS.foodPortfolioEnabled) {
      return createStateOverHome("FoodRanking", { userId: authorId, ...parseFoodQuery(rawPath) });
    }
    return createStateOverHome("UserProfile", { authorId });
  }
  // People here: https://usehungry.com/people?stall=:id or /people?dish=:id.
  if (
    path === "people" &&
    FEATURE_FLAGS.foodPortfolioEnabled &&
    FEATURE_FLAGS.followConnectionsEnabled
  ) {
    const params = parsePlacePeopleQuery(rawPath);
    return params ? createStateOverHome("PlacePeople", params) : undefined;
  }
  // Shared searches: https://usehungry.com/search?q=laksa&filter=Halal&mode=stalls
  if (path === "search") {
    return createStateOverHome("SearchResults", parseSearchDeepLinkQuery(rawPath));
  }
  if (FEATURE_FLAGS.portfoliosEnabled && parts[0] === "portfolio") {
    const portfolioId = decodePathSegment(parts[1]);
    return portfolioId ? createStateOverHome("PortfolioPublicView", { portfolioId }) : undefined;
  }
  if (FEATURE_FLAGS.merchantCentreEnabled && parts[0] === "merchant") {
    // Merchant notifications link to hungry://merchant/inbox, /analytics and so on.
    const screen =
      parts[1] && Object.prototype.hasOwnProperty.call(MERCHANT_LINK_SCREENS, parts[1])
        ? MERCHANT_LINK_SCREENS[parts[1]]
        : undefined;
    // Over Home so a cold start has a way back to customer mode instead of stranding the user.
    return screen
      ? createStateOverHome("MerchantTabs", { screen })
      : createStateOverHome("MerchantTabs");
  }
  if (FEATURE_FLAGS.hungryWheelEnabled && parts[0] === "join") {
    const code = decodePathSegment(parts[1]);
    return createState(
      "WheelStack",
      code ? { screen: "WheelHome", params: { code } } : { screen: "WheelHome" },
    );
  }
  if (path === "follow-requests" && FEATURE_FLAGS.followConnectionsEnabled) {
    return createStateOverHome("FollowRequests");
  }
  if (path === "following" && FEATURE_FLAGS.foodPortfolioEnabled) {
    return createStateOverHome("FollowingFeed");
  }
  if (path === "leaderboard" && FEATURE_FLAGS.foodPortfolioEnabled) {
    return createStateOverHome("Leaderboard");
  }
  return undefined;
}

function sanitizeLinkingState(state: LinkingState | undefined) {
  if (!state?.routes?.length) return state;

  const sanitizedRoutes: LinkingRoute[] = [];
  for (const route of state.routes) {
    const params = sanitizeRouteParams(String(route.name), route.params);
    if (route.params && !params) return undefined;
    sanitizedRoutes.push(params ? { ...route, params } : { ...route, params: undefined });
  }

  return { ...state, routes: sanitizedRoutes };
}

const SHARED_LINK_ROUTES = new Set([
  "DishDetail",
  "StallDetail",
  "ActivityPostDetail",
  "ReviewDetail",
  "PortfolioPublicView",
  "UserProfile",
  "FoodRanking",
  "WheelStack",
]);

function trackSharedLinkOpened(state: LinkingState, rawPath: string) {
  const route = state.routes[state.routes.length - 1];
  if (!route || !SHARED_LINK_ROUTES.has(String(route.name))) return;
  const source = parseShareSource(rawPath);
  if (source) rememberShareAttribution({ source, route: String(route.name) });
  trackAnalyticsEvent("shared_link_opened", {
    route: String(route.name),
    ...(source ? { share_source: source } : {}),
  });
}

const PUBLIC_GUEST_LINK_ROUTES = new Set([
  "DishDetail",
  "StallDetail",
  "Reviews",
  "ReviewDetail",
  "PortfolioPublicView",
  "ActivityPostDetail",
  "UserProfile",
  "FoodRanking",
  "HandleLink",
]);

export function isGuestShareUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "hungry:" &&
      (parsed.protocol !== "https:" || parsed.hostname !== new URL(WEB_BASE_URL).hostname)
    ) {
      return false;
    }
    const path =
      parsed.protocol === "hungry:" ? parsed.hostname + parsed.pathname : parsed.pathname;
    const state = sanitizeLinkingState(buildStateFromPath(path));
    const route = state?.routes.at(-1);
    return route !== undefined && PUBLIC_GUEST_LINK_ROUTES.has(route.name);
  } catch {
    return false;
  }
}

function isAuthRouteState(state: LinkingState | undefined): boolean {
  const activeRoute = state?.routes?.[state.routes.length - 1];
  return activeRoute?.name === "AuthStack";
}

// Auth screens that only make sense signed out: a signed-in user who opens a "Log in" link
// (or an old confirmation email with no code) would be stranded there, so they go Home.
function isSignedOutOnlyAuthState(state: LinkingState): boolean {
  const activeRoute = state.routes[state.routes.length - 1];
  const params = activeRoute?.params as
    | { screen?: string; params?: Record<string, unknown> }
    | undefined;
  const screen = params?.screen;
  if (screen === "Login" || screen === "SignUp" || screen === "ForgotPassword") return true;
  return screen === "EmailVerification" && !params?.params?.code;
}

function signedOutState(
  hasCompletedOnboarding: boolean | undefined,
  onboardingCompletionPending?: boolean,
  returningAccountIntent?: boolean,
): LinkingState {
  // As Splash does: someone who finished the quiz but not the account step resumes there.
  if (onboardingCompletionPending) {
    return createState("OnboardingStack", { screen: "OnboardingAuth" });
  }
  return hasCompletedOnboarding || returningAccountIntent
    ? createState("AuthStack", { screen: "Login" })
    : createState("OnboardingStack", { screen: "OnboardingWelcome" });
}

/**
 * Removes `email` from a URL's query string. Login, Forgot password and the verify screen carry
 * the address as a param so the next screen can fill it in, and on web React Navigation would
 * write it into the address bar, history and any shared or logged URL. The dish page's
 * in-app params go too: `prefill` (an object, which would read `prefill=[object Object]`) and,
 * on a /dish/ path, `source` (reload and shared links say `deep_link` instead).
 */
export function stripEmailQuery(path: string): string {
  const queryStart = path.indexOf("?");
  if (queryStart < 0) return path;
  const hashStart = path.indexOf("#", queryStart);
  const query = path.slice(queryStart + 1, hashStart < 0 ? undefined : hashStart);
  const dropped = new Set(["email", "prefill"]);
  if (/^\/?dish\//.test(path)) dropped.add("source");
  const kept = query.split("&").filter((pair) => {
    if (!pair) return false;
    const key = pair.split("=")[0];
    try {
      return !dropped.has(decodeURIComponent(key).toLowerCase());
    } catch {
      return true;
    }
  });
  const hash = hashStart < 0 ? "" : path.slice(hashStart);
  return `${path.slice(0, queryStart)}${kept.length > 0 ? `?${kept.join("&")}` : ""}${hash}`;
}

/** Wraps React Navigation's getPathFromState so no URL it builds carries an email address. */
export function withoutEmailParam<State, Options>(
  getPathFromState: (state: State, options?: Options) => string,
) {
  return (state: State, options?: Options) => stripEmailQuery(getPathFromState(state, options));
}

export function createRootLinking(
  prefix: string,
  getAuthState: () => LinkingAuthState = () => ({
    isAuthReady: true,
    isAuthenticated: true,
    hasCompletedOnboarding: true,
  }),
  onProtectedRoute?: (route: LinkingRoute) => void,
) {
  return {
    prefixes: [prefix, "hungry://", WEB_BASE_URL],
    config: {
      // With Home as the initial route, a [MainTabs, target] link state on a
      // running app becomes a navigate to the target instead of a stack reset.
      initialRouteName: "MainTabs" as const,
      screens: {
        AuthStack: {
          screens: {
            Login: "login",
            SignUp: "signup",
            ForgotPassword: "forgot-password",
            // EmailVerification is intentionally not mapped here: auth/confirm is
            // parsed in buildStateFromPath only, so in-app navigation to the
            // verification screen never writes /auth/confirm into the web URL
            // (which would re-open AuthStack when the signed-in navigator mounts).
            ResetPassword: "auth/reset",
            EmailChange: "auth/email-change",
          },
        },
        MainTabs: {
          screens: {
            Home: "home",
            ...(FEATURE_FLAGS.favouritesEnabled ? { Saved: "saved" } : {}),
          },
        },
        // Param names match what callers pass (dishId/venueId) so generated URLs
        // never render as /venue/undefined.
        DishDetail: "dish/:dishId",
        StallDetail: "venue/:venueId",
        ...(FEATURE_FLAGS.activityEnabled ? { ActivityPostDetail: "post/:postId" } : {}),
        ...(FEATURE_FLAGS.postCreationEnabled ? { Post: "post" } : {}),
        ...(FEATURE_FLAGS.reviewCreationEnabled
          ? { Reviews: "reviews", ReviewDetail: "review/:reviewId" }
          : {}),
        ...(FEATURE_FLAGS.activityEnabled ? { ActivityInbox: "activity" } : {}),
        HandleLink: "u/:handle",
        FollowRequests: "follow-requests",
        // The new-dishes digest push opens the Following feed.
        ...(FEATURE_FLAGS.foodPortfolioEnabled
          ? { FollowingFeed: "following", Leaderboard: "leaderboard" }
          : {}),
        UserProfile: "user/:authorId",
        SearchResults: "search",
        ...(FEATURE_FLAGS.portfoliosEnabled
          ? { PortfolioPublicView: "portfolio/:portfolioId" }
          : {}),
        ...(FEATURE_FLAGS.merchantCentreEnabled
          ? {
              MerchantTabs: {
                path: "merchant",
                screens: {
                  Dashboard: "",
                  Menu: "menu",
                  Analytics: "analytics",
                  Profile: "profile",
                  VerificationCentre: "verification",
                  MerchantSettings: "settings",
                  CustomerInbox: "inbox",
                },
              },
            }
          : {}),
        ...(FEATURE_FLAGS.hungryWheelEnabled
          ? {
              WheelStack: {
                path: "join/:code?",
                screens: { WheelHome: "" },
              },
            }
          : {}),
      },
    },
    getStateFromPath(path: string) {
      const state = sanitizeLinkingState(buildStateFromPath(path));
      if (!state) return undefined;
      if (isAuthRouteState(state)) {
        const { isAuthReady, isAuthenticated } = getAuthState();
        if (isAuthReady && isAuthenticated && isSignedOutOnlyAuthState(state)) {
          return createState("MainTabs", { screen: "Home" });
        }
        return state;
      }
      trackSharedLinkOpened(state, path);

      const {
        isAuthReady,
        isAuthenticated,
        isGuestBrowsing,
        hasCompletedOnboarding,
        onboardingCompletionPending,
        returningAccountIntent,
        onAuthRedirect,
      } = getAuthState();
      const activeRoute = state.routes[state.routes.length - 1];
      const rememberRoute = (route: LinkingRoute | undefined) => {
        if (!route) return;
        onAuthRedirect?.(route);
        onProtectedRoute?.(route);
      };
      if (!isAuthReady) {
        rememberRoute(activeRoute);
        return undefined;
      }
      if (!isAuthenticated) {
        if (isGuestBrowsing && activeRoute && PUBLIC_GUEST_LINK_ROUTES.has(activeRoute.name)) {
          return state;
        }
        rememberRoute(activeRoute);
        return signedOutState(
          hasCompletedOnboarding,
          onboardingCompletionPending,
          returningAccountIntent,
        );
      }

      return state;
    },
  };
}

/**
 * Reads q, filter and mode from a search link; anything unexpected is dropped. The filter
 * allowlist is the set of filter chips on the results screen (one or several, comma
 * separated), so every chip state can be linked and nothing that is not a chip is accepted.
 */
/** /people?stall=:id or /people?dish=:id: exactly one safe id, or nothing. */
export function parsePlacePeopleQuery(
  rawPath: string,
): { venueId: string } | { dishId: string } | undefined {
  const queryIndex = rawPath.indexOf("?");
  if (queryIndex < 0) return undefined;
  const params = new URLSearchParams(rawPath.slice(queryIndex + 1).split("#")[0]);
  const stall = params.get("stall");
  const dish = params.get("dish");
  if (stall !== null && dish === null && isSafeDeepLinkId(stall)) return { venueId: stall };
  if (dish !== null && stall === null && isSafeDeepLinkId(dish)) return { dishId: dish };
  return undefined;
}

function parseFoodQuery(rawPath: string): { foodType?: string } {
  const queryIndex = rawPath.indexOf("?");
  if (queryIndex < 0) return {};
  const params = new URLSearchParams(rawPath.slice(queryIndex + 1).split("#")[0]);
  const foodType = sanitizeSearchQuery(params.get("food") ?? "", 80);
  return foodType ? { foodType } : {};
}

export function parseSearchDeepLinkQuery(rawPath: string): Record<string, unknown> {
  const queryIndex = rawPath.indexOf("?");
  if (queryIndex < 0) return {};
  const params = new URLSearchParams(rawPath.slice(queryIndex + 1).split("#")[0]);
  const query = sanitizeSearchQuery(params.get("q") ?? "", 80);
  const filters = parseFilterIds(params.get("filter") ?? "");
  const mode = params.get("mode");
  return {
    ...(query ? { initialQuery: query } : {}),
    ...(filters.length ? { initialFilter: filters.join(",") } : {}),
    ...(mode === "stalls" || mode === "dishes" ? { browseMode: mode } : {}),
  };
}

export function parseOrderDeepLinkQuery(rawPath: string): { venueId?: string } {
  const queryIndex = rawPath.indexOf("?");
  if (queryIndex < 0) return {};
  const query = rawPath.slice(queryIndex + 1);
  const params = new URLSearchParams(query);
  const venueId = params.get("venueId") ?? undefined;
  return isSafeDeepLinkId(venueId) ? { venueId } : {};
}
