import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { getPathFromState } from "@react-navigation/core";

import { FEATURE_FLAGS } from "@/constants/featureFlags";
import {
  createRootLinking,
  parseAuthCallbackParams,
  parseOrderDeepLinkQuery,
  parsePlacePeopleQuery,
  stripEmailQuery,
  withoutEmailParam,
} from "@/app/navigation/linking";

test("linking exposes dish, venue, Saved, and Reviews while preserving legacy paths", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  const screens = linking.config.screens as Record<string, unknown>;
  const authStack = screens.AuthStack as { screens: Record<string, string> };

  assert.equal(authStack.screens.ResetPassword, "auth/reset");
  assert.equal(authStack.screens.EmailVerification, undefined);
  // Path params must match the params callers navigate with (dishId/venueId).
  assert.equal(screens.DishDetail, "dish/:dishId");
  assert.equal(screens.StallDetail, "venue/:venueId");
  // Post pages open from links only while Activity is on (it follows the Food Portfolio flag).
  assert.equal(
    screens.ActivityPostDetail,
    FEATURE_FLAGS.activityEnabled ? "post/:postId" : undefined,
  );
  // The composer is named for what it does; /order still works as an alias.
  assert.equal(screens.Post, "post");
  assert.equal(screens.ReviewDetail, "review/:reviewId");
  assert.equal(screens.Reviews, "reviews");
  assert.equal(screens.ActivityInbox, FEATURE_FLAGS.activityEnabled ? "activity" : undefined);
  assert.equal(screens.FollowRequests, "follow-requests");
  assert.equal(screens.MerchantTabs, undefined);
  assert.deepEqual(screens.MainTabs, {
    screens: { Home: "home", ...(FEATURE_FLAGS.favouritesEnabled ? { Saved: "saved" } : {}) },
  });
});

test("with the Food Portfolio on, /following and /leaderboard open their screens", () => {
  const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const saved = flags.foodPortfolioEnabled;
  flags.foodPortfolioEnabled = true;
  try {
    const linking = createRootLinking("exp://127.0.0.1:8081/--/");
    const screens = linking.config.screens as Record<string, unknown>;
    // The new-dishes digest push links to usehungry.com/following.
    assert.equal(screens.FollowingFeed, "following");
    assert.equal(screens.Leaderboard, "leaderboard");
  } finally {
    flags.foodPortfolioEnabled = saved;
  }
  const off = createRootLinking("exp://127.0.0.1:8081/--/").config.screens as Record<
    string,
    unknown
  >;
  if (!saved) assert.equal(off.FollowingFeed, undefined);
});

test("/user/:id/people opens their People screen with the Food Portfolio on; /portfolio opens their food ranking", () => {
  const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const saved = flags.foodPortfolioEnabled;
  flags.foodPortfolioEnabled = true;
  const signedIn = () => ({ isAuthReady: true, isAuthenticated: true });
  try {
    const linking = createRootLinking("exp://127.0.0.1:8081/--/", signedIn);
    assert.deepEqual(linking.getStateFromPath("user/user-1/people")?.routes?.[1], {
      name: "UserFollowers",
      params: { userId: "user-1" },
    });
    assert.deepEqual(linking.getStateFromPath("user/user-1/portfolio")?.routes?.[1], {
      name: "FoodRanking",
      params: { userId: "user-1" },
    });
    // A push about one food opens that food.
    const foodLink = (query: string) =>
      linking.getStateFromPath(`user/user-1/portfolio${query}`)?.routes?.[1]?.params;
    assert.deepEqual(foodLink("?food=Chicken%20Rice"), {
      userId: "user-1",
      foodType: "Chicken Rice",
    });
    assert.deepEqual(foodLink("?food=Rojak%20%26%20%E9%9D%A2#x"), {
      userId: "user-1",
      foodType: "Rojak & 面",
    });
    assert.deepEqual(foodLink("?food=%20"), { userId: "user-1" });
    assert.deepEqual(foodLink(`?food=${"a".repeat(200)}`), {
      userId: "user-1",
      foodType: "a".repeat(80),
    });
    assert.equal(linking.getStateFromPath("user/%3Cscript%3E/people"), undefined);
    assert.equal(linking.getStateFromPath("user/%3Cscript%3E/portfolio"), undefined);
  } finally {
    flags.foodPortfolioEnabled = saved;
  }
  if (!saved) {
    const off = createRootLinking("exp://127.0.0.1:8081/--/", signedIn);
    assert.equal(off.getStateFromPath("user/user-1/people")?.routes?.[1]?.name, "UserProfile");
    assert.equal(off.getStateFromPath("user/user-1/portfolio")?.routes?.[1]?.name, "UserProfile");
  }
});

test("/people?stall= and /people?dish= open People here with follows on; one safe id only", () => {
  const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const saved = { food: flags.foodPortfolioEnabled, follows: flags.followConnectionsEnabled };
  flags.foodPortfolioEnabled = true;
  flags.followConnectionsEnabled = true;
  const signedIn = () => ({ isAuthReady: true, isAuthenticated: true });
  try {
    const linking = createRootLinking("exp://127.0.0.1:8081/--/", signedIn);
    assert.deepEqual(linking.getStateFromPath("people?stall=venue-1")?.routes?.[1], {
      name: "PlacePeople",
      params: { venueId: "venue-1" },
    });
    assert.deepEqual(linking.getStateFromPath("people?dish=dish-1")?.routes?.[1], {
      name: "PlacePeople",
      params: { dishId: "dish-1" },
    });
    assert.equal(linking.getStateFromPath("people?stall=v1&dish=d1"), undefined);
    assert.equal(linking.getStateFromPath("people"), undefined);
    assert.equal(linking.getStateFromPath("people?stall=%3Cscript%3E"), undefined);
  } finally {
    flags.foodPortfolioEnabled = saved.food;
    flags.followConnectionsEnabled = saved.follows;
  }
  assert.deepEqual(parsePlacePeopleQuery("people?dish=d-2#x"), { dishId: "d-2" });
  assert.equal(parsePlacePeopleQuery("people?stall="), undefined);
});

test("weekly picks /home link opens the Home tab", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  assert.deepEqual(linking.getStateFromPath("home")?.routes?.[0], {
    name: "MainTabs",
    params: { screen: "Home" },
  });
});

test("order deep link parses venueId query parameter", () => {
  assert.deepEqual(parseOrderDeepLinkQuery("order?venueId=venue-tian-tian"), {
    venueId: "venue-tian-tian",
  });
  assert.deepEqual(parseOrderDeepLinkQuery("order"), {});
  assert.deepEqual(parseOrderDeepLinkQuery("order?venueId=<script>alert(1)</script>"), {});
});

test("fresh users are sent to onboarding before protected catalog deep links", () => {
  let capturedRoute: { name: string; params?: Record<string, unknown> } | undefined;
  const linking = createRootLinking(
    "exp://127.0.0.1:8081/--/",
    () => ({
      isAuthReady: true,
      isAuthenticated: false,
      hasCompletedOnboarding: false,
    }),
    (route) => {
      capturedRoute = route;
    },
  );

  assert.deepEqual(linking.getStateFromPath("dish/dish-123")?.routes?.[0], {
    name: "OnboardingStack",
    params: { screen: "OnboardingWelcome" },
  });
  assert.deepEqual(capturedRoute, {
    name: "DishDetail",
    params: { dishId: "dish-123", source: "deep_link" },
  });
});

test("a deep-link cold start with the account step pending resumes OnboardingAuth, not Login", () => {
  let capturedRoute: { name: string; params?: Record<string, unknown> } | undefined;
  const linking = createRootLinking(
    "exp://127.0.0.1:8081/--/",
    () => ({
      isAuthReady: true,
      isAuthenticated: false,
      hasCompletedOnboarding: true,
      onboardingCompletionPending: true,
    }),
    (route) => {
      capturedRoute = route;
    },
  );

  assert.deepEqual(linking.getStateFromPath("dish/dish-123")?.routes?.[0], {
    name: "OnboardingStack",
    params: { screen: "OnboardingAuth" },
  });
  assert.deepEqual(capturedRoute, {
    name: "DishDetail",
    params: { dishId: "dish-123", source: "deep_link" },
  });
});

test("onboarded signed-out users are sent to login and retain a safe return route", () => {
  let authState = {
    isAuthReady: true,
    isAuthenticated: false,
    hasCompletedOnboarding: true,
  };
  let capturedRoute: { name: string; params?: Record<string, unknown> } | undefined;
  const linking = createRootLinking(
    "exp://127.0.0.1:8081/--/",
    () => authState,
    (route) => {
      capturedRoute = route;
    },
  );

  assert.deepEqual(linking.getStateFromPath("dish/dish-123")?.routes?.[0], {
    name: "AuthStack",
    params: { screen: "Login" },
  });
  assert.deepEqual(capturedRoute, {
    name: "DishDetail",
    params: { dishId: "dish-123", source: "deep_link" },
  });

  // Cold start before auth settles: nothing opens, but the link is remembered.
  authState = { ...authState, isAuthReady: false };
  assert.equal(linking.getStateFromPath("order"), undefined);
  assert.deepEqual(capturedRoute, { name: "Post", params: undefined });

  authState = { ...authState, isAuthReady: true, isAuthenticated: true };
  assert.deepEqual(linking.getStateFromPath("dish/dish-123")?.routes?.[1], {
    name: "DishDetail",
    params: { dishId: "dish-123", source: "deep_link" },
  });
});

test("deep-link sanitization rejects unsafe and malformed parameters", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  assert.equal(linking.getStateFromPath("dish/<script>alert(1)</script>"), undefined);
  assert.equal(linking.getStateFromPath("dish/"), undefined);
  assert.equal(linking.getStateFromPath("venue/"), undefined);
});

test("venue and dish deep links round-trip with the params callers navigate with", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  assert.deepEqual(linking.getStateFromPath("venue/venue-tian-tian")?.routes?.[1], {
    name: "StallDetail",
    params: { venueId: "venue-tian-tian" },
  });
  const options = linking.config as Parameters<typeof getPathFromState>[1];
  assert.equal(
    getPathFromState(
      { routes: [{ name: "StallDetail", params: { venueId: "venue-tian-tian" } }] },
      options,
    ),
    "/venue/venue-tian-tian",
  );
  assert.equal(
    getPathFromState({ routes: [{ name: "DishDetail", params: { dishId: "dish-1" } }] }, options),
    "/dish/dish-1",
  );
  assert.equal(linking.getStateFromPath("venue/<script>"), undefined);
});

test("password reset callback carries the PKCE code into ResetPassword params", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/", () => ({
    isAuthReady: true,
    isAuthenticated: false,
    hasCompletedOnboarding: true,
  }));
  assert.deepEqual(linking.getStateFromPath("auth/callback?code=abc-123")?.routes?.[0], {
    name: "AuthStack",
    params: { screen: "ResetPassword", params: { code: "abc-123" }, pop: true },
  });
  assert.deepEqual(
    linking.getStateFromPath(
      "auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid",
    )?.routes?.[0],
    {
      name: "AuthStack",
      params: { screen: "ResetPassword", params: { error: "expired" }, pop: true },
    },
  );
  assert.deepEqual(linking.getStateFromPath("auth/callback")?.routes?.[0], {
    name: "AuthStack",
    params: { screen: "ResetPassword", pop: true },
  });
  // auth/reset is the current password-reset redirect (AUTH_REDIRECTS.passwordReset).
  assert.deepEqual(linking.getStateFromPath("auth/reset?code=abc-123")?.routes?.[0], {
    name: "AuthStack",
    params: { screen: "ResetPassword", params: { code: "abc-123" }, pop: true },
  });
});

test("sign-up confirmation uses a distinct path that opens email verification", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/", () => ({
    isAuthReady: true,
    isAuthenticated: false,
    hasCompletedOnboarding: false,
  }));
  assert.deepEqual(linking.getStateFromPath("auth/confirm?code=xyz-789")?.routes?.[0], {
    name: "AuthStack",
    params: { screen: "EmailVerification", params: { code: "xyz-789" }, pop: true },
  });
  assert.deepEqual(parseAuthCallbackParams("auth/confirm#error=server_error"), {
    error: "invalid",
  });
  assert.deepEqual(parseAuthCallbackParams("auth/confirm?code=<script>"), { error: "invalid" });
  assert.deepEqual(parseAuthCallbackParams("auth/confirm"), {});
});

test("old catalog deep links open the dish or stall page and reject other kinds", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  assert.deepEqual(linking.getStateFromPath("catalog/venue/venue-1")?.routes?.[1], {
    name: "StallDetail",
    params: { venueId: "venue-1" },
  });
  assert.deepEqual(linking.getStateFromPath("catalog/dish/dish-1")?.routes?.[1], {
    name: "DishDetail",
    params: { dishId: "dish-1", source: "deep_link" },
  });
  assert.equal(linking.getStateFromPath("catalog/menu/venue-1"), undefined);
  assert.equal(linking.getStateFromPath("catalog/dish/<script>"), undefined);
  // Legacy dish/venue routes always open the full DishDetail / StallDetail screens
  // (including in supabase mode), and old /catalog/:kind/:id links open the same screens.
  assert.equal(linking.getStateFromPath("dish/dish-1")?.routes?.[1]?.name, "DishDetail");
  assert.equal(linking.getStateFromPath("venue/venue-1")?.routes?.[1]?.name, "StallDetail");
  assert.equal(linking.getStateFromPath("stall/venue-1")?.routes?.[1]?.name, "StallDetail");
  const source = readFileSync(path.join(process.cwd(), "src/app/navigation/linking.ts"), "utf8");
  assert.doesNotMatch(source, /catalogReadV2/);
  assert.doesNotMatch(source, /isCatalogDeepLinkMode/);
});

test("wheel /join/:code link puts the code on the WheelHome route", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  assert.deepEqual(linking.getStateFromPath("join/ABC123")?.routes?.[0], {
    name: "WheelStack",
    params: { screen: "WheelHome", params: { code: "ABC123" } },
  });
  assert.equal(linking.getStateFromPath("join/%3Cscript%3E"), undefined);
});

test("cold-start shared links open on top of Home so Back leads somewhere", () => {
  // Signed in: the app is sign-in only, so signed-out links go to Login instead.
  const linking = createRootLinking("exp://127.0.0.1:8081/--/", () => ({
    isAuthReady: true,
    isAuthenticated: true,
  }));
  const home = { name: "MainTabs", params: { screen: "Home" } };
  for (const [path, name] of [
    ["dish/dish-1", "DishDetail"],
    ["venue/venue-1", "StallDetail"],
    ["user/user-1", "UserProfile"],
    ["search?q=laksa", "SearchResults"],
  ]) {
    const state = linking.getStateFromPath(path);
    assert.equal(state?.index, 1, path);
    assert.deepEqual(state?.routes?.[0], home, path);
    assert.equal(state?.routes?.[1]?.name, name, path);
  }
  // Home is the linking initial route, so on a running app the two-route state
  // becomes a navigate to the target rather than a reset of the whole stack.
  assert.equal((linking.config as { initialRouteName?: string }).initialRouteName, "MainTabs");
});

test("/post opens the composer like /order; /post/:id opens a post only while Activity is on", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  const getStateFromPath = linking.getStateFromPath;
  assert.deepEqual(getStateFromPath("post?venueId=venue-tian-tian")?.routes?.[0], {
    name: "Post",
    params: { venueId: "venue-tian-tian" },
  });
  assert.deepEqual(getStateFromPath("order?venueId=venue-tian-tian")?.routes?.[0], {
    name: "Post",
    params: { venueId: "venue-tian-tian" },
  });
  const postLink = getStateFromPath("post/abc-123")?.routes?.[1]?.name;
  if (FEATURE_FLAGS.activityEnabled) assert.equal(postLink, "ActivityPostDetail");
  else assert.notEqual(postLink, "ActivityPostDetail");
});

test("review/:id links open the review page once signed in (sign-in only)", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/", () => ({
    isAuthReady: true,
    isAuthenticated: true,
  }));
  const getStateFromPath = linking.getStateFromPath;
  const id = "11111111-2222-3333-4444-555555555555";
  assert.deepEqual(getStateFromPath(`review/${id}?src=whatsapp`)?.routes, [
    { name: "MainTabs", params: { screen: "Home" } },
    { name: "ReviewDetail", params: { reviewId: id } },
  ]);
  const signedOut = createRootLinking("exp://127.0.0.1:8081/--/", () => ({
    isAuthReady: true,
    isAuthenticated: false,
  })).getStateFromPath(`review/${id}`);
  assert.notEqual(signedOut?.routes?.at(-1)?.name, "ReviewDetail");
  assert.equal(getStateFromPath("review/"), undefined);
  assert.equal(getStateFromPath("review/%3Cscript%3E"), undefined);
});

test("a web URL never carries the email a screen was opened with (AUTH4-19)", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  const options = linking.config as Parameters<typeof getPathFromState>[1];
  const pathFor = withoutEmailParam(getPathFromState);
  for (const [screen, params] of [
    ["Login", { email: "mei@example.sg" }],
    ["ForgotPassword", { email: "mei@example.sg" }],
    ["ResetPassword", { email: "mei@example.sg", code: "pkce-code" }],
  ] as const) {
    const state = {
      routes: [{ name: "AuthStack", state: { routes: [{ name: screen, params }] } }],
    };
    const raw = getPathFromState(state, options);
    assert.match(raw, /email=/, `${screen}: the default path would carry the address`);
    const clean = pathFor(state, options);
    assert.doesNotMatch(clean, /email/i, screen);
    assert.ok(clean.startsWith("/"), clean);
  }
  // The rest of the query is kept.
  assert.equal(stripEmailQuery("/auth/reset?code=abc&email=a%40b.sg"), "/auth/reset?code=abc");
  assert.equal(stripEmailQuery("/login?email=a%40b.sg"), "/login");
  assert.equal(stripEmailQuery("/login?email=a%40b.sg#top"), "/login#top");
  assert.equal(stripEmailQuery("/search?q=email&mode=stalls"), "/search?q=email&mode=stalls");
  assert.equal(stripEmailQuery("/home"), "/home");
});

test("both navigators build web URLs without the email", () => {
  for (const file of ["RootNavigator.tsx", "PreAuthNavigator.tsx"]) {
    const source = readFileSync(path.join(process.cwd(), "src/app/navigation", file), "utf8");
    assert.match(source, /getPathFromState: withoutEmailParam\(getPathFromState\)/, file);
  }
});

test("dish and stall page URLs carry neither the in-app source nor the prefill object", () => {
  const linking = createRootLinking("exp://127.0.0.1:8081/--/");
  const options = linking.config as Parameters<typeof getPathFromState>[1];
  const pathFor = withoutEmailParam(getPathFromState);
  const state = {
    routes: [
      {
        name: "DishDetail",
        params: {
          dishId: "dish-1",
          source: "more_from_stall",
          prefill: { name: "Laksa", price: 5 },
        },
      },
    ],
  };
  assert.match(getPathFromState(state, options), /prefill=%5Bobject/, "the default path leaks it");
  assert.equal(pathFor(state, options), "/dish/dish-1");
  const stall = {
    routes: [{ name: "StallDetail", params: { venueId: "v1", prefill: { name: "Laksa" } } }],
  };
  assert.doesNotMatch(pathFor(stall, options), /prefill/);

  // `source` on other pages (search) is a real param and stays.
  assert.equal(stripEmailQuery("/search?source=search_typed"), "/search?source=search_typed");
  assert.equal(stripEmailQuery("/dish/d1?source=home&prefill=x&x=1"), "/dish/d1?x=1");
});
