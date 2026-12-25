// A preload mounts the real screen off screen and runs its effects, so a search page that is
// preloaded searches, and counts the search, before anyone opens it. These tests mount screens
// through a real stack router and check that Hungry's preloads can no longer do that.
// Run with `npm run test:render src/app/screens/search/searchPreload.render.test.tsx`.

import assert from "node:assert/strict";
import {
  createNavigatorFactory,
  NavigationContainer,
  StackRouter,
  useNavigationBuilder,
} from "@react-navigation/native";
import { act, createElement, Fragment, type ReactNode } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { DishSearchScreen } from "@/app/screens/search/DishSearchScreen";
import { SearchResultsScreen } from "@/app/screens/search/SearchResultsScreen";
import { NON_PRELOADABLE_ROUTES, preloadRoute } from "@/features/navigation/prefetch";
import {
  clearTrackedAnalyticsEvents,
  getTrackedAnalyticsEvents,
} from "@/lib/analytics/mockAnalytics";
import {
  EXPERIMENTS,
  resetExperimentSession,
  setExperimentFlagSource,
} from "@/lib/experiments/experiments";
import type { CatalogPage, CatalogRawDishCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSearchStore } from "@/store/useSearchStore";
import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

type StackNavigation = {
  navigate: (name: string, params?: object) => void;
  preload: (name: string, params?: object) => void;
};
let home: StackNavigation;

/** The native stack is stubbed in render tests; like it, this one also renders preloaded routes. */
function PreloadingStack(props: { children: ReactNode }) {
  const { state, descriptors, describe, NavigationContent } = useNavigationBuilder(
    StackRouter,
    props as never,
  ) as unknown as {
    state: { routes: { key: string }[]; preloadedRoutes: { key: string }[] };
    descriptors: Record<string, { render: () => ReactNode }>;
    describe: (route: object, placeholder: boolean) => { render: () => ReactNode };
    NavigationContent: (props: { children: ReactNode }) => ReactNode;
  };
  return createElement(NavigationContent as never, null, [
    ...state.routes.map((route) =>
      createElement(Fragment, { key: route.key }, descriptors[route.key].render()),
    ),
    ...state.preloadedRoutes.map((route) =>
      createElement(Fragment, { key: route.key }, describe(route, true).render()),
    ),
  ]);
}
const Stack = createNavigatorFactory(PreloadingStack as never)() as unknown as {
  Navigator: never;
  Screen: never;
};

function HomeStandIn({ navigation }: { navigation: StackNavigation }) {
  home = navigation;
  return null;
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function openHome() {
  await render(
    createElement(
      NavigationContainer,
      null,
      createElement(
        Stack.Navigator,
        null,
        createElement(Stack.Screen, { name: "Discover", component: HomeStandIn } as never),
        createElement(Stack.Screen, { name: "SearchHome", component: DishSearchScreen } as never),
        createElement(Stack.Screen, {
          name: "SearchResults",
          component: SearchResultsScreen,
        } as never),
      ),
    ),
  );
}

const dish: CatalogRawDishCard = {
  id: "d1",
  venueId: "v1",
  buildingId: "maxwell",
  name: "Laksa",
  venueName: "Laksa Stall",
  price: 5,
  cuisineTags: [],
  dietaryFlags: [],
  sectionTags: [],
  verificationStatus: "raw",
  menuRightsStatus: "merchant_owned",
  mediaRightsStatus: "merchant_owned",
};

let restore: (() => void) | undefined;
/** Counts the searches sent; each answers with one dish. */
function countSearches() {
  const service = getCatalogRawService();
  const original = service.listDishes;
  const queries: string[] = [];
  service.listDishes = async (request): Promise<CatalogPage<CatalogRawDishCard>> => {
    queries.push(request.query ?? "");
    return { items: [dish], releaseId: "r1", matchCount: 1, totals: { venues: 1, dishes: 1 } };
  };
  restore = () => {
    service.listDishes = original;
  };
  return queries;
}

/** Everything a committed search leaves behind for a signed-in diner. */
const searchTraces = () => ({
  events: getTrackedAnalyticsEvents().filter(({ event }) => event === "search_query").length,
  intents: useFeedFeedbackStore
    .getState()
    .sessionIntents.filter(({ source }) => source === "search_query").length,
  taste: useProfileStore
    .getState()
    .tasteInteractionEvents.filter(({ type, query }) => type === "search_query" && query).length,
  recent: useSearchStore.getState().recentSearches.filter((text) => /laksa/i.test(text)).length,
});

beforeEach(async () => {
  await enterScenario("user");
  clearTrackedAnalyticsEvents();
  useSearchStore.setState({ recentSearches: [] });
  useProfileStore.setState({ tasteInteractionEvents: [] });
  useFeedFeedbackStore.getState().clearSessionIntents();
});

afterEach(async () => {
  await cleanup();
  restore?.();
  restore = undefined;
  setExperimentFlagSource(undefined);
  resetExperimentSession();
});

const PARAMS = { browseMode: "dishes", initialQuery: "laksa" };

test("the results page counts a search as soon as it mounts, even if it is only preloaded", async () => {
  // Why the page may never be preloaded: the navigator's own preload, past the app's guard.
  const queries = countSearches();
  await openHome();
  await act(async () => home.preload("SearchResults", PARAMS));
  await wait(400);
  assert.ok(queries.includes("laksa"), "the hidden page searched");
  assert.deepEqual(searchTraces(), { events: 1, intents: 1, taste: 1, recent: 1 });
});

test("preloading a results page from the app searches nothing and records nothing", async () => {
  const queries = countSearches();
  await openHome();
  preloadRoute(home, "SearchResults", PARAMS);
  await wait(1_200);
  assert.deepEqual(queries, []);
  assert.deepEqual(searchTraces(), { events: 0, intents: 0, taste: 0, recent: 0 });

  // The browse pages are the same grid.
  for (const route of ["SearchResults", "BrowseDishes", "BrowseStalls"]) {
    assert.ok(NON_PRELOADABLE_ROUTES.has(route), route);
  }

  // Opening it for real still searches once and records once.
  await act(async () => home.navigate("SearchResults", PARAMS));
  await wait(400);
  assert.equal(queries.filter((query) => query === "laksa").length, 1);
  assert.deepEqual(searchTraces(), { events: 1, intents: 1, taste: 1, recent: 1 });
});

test("Search home may be preloaded, but counts nobody into its experiment until it is opened", async () => {
  countSearches();
  // The experiment ships as a draft; the test runs it as if it were live.
  const definition = EXPERIMENTS.search_home_featured_v1 as { status: string };
  const status = definition.status;
  definition.status = "running";
  const restoreSearches = restore;
  restore = () => {
    definition.status = status;
    restoreSearches?.();
  };
  let exposures = 0;
  setExperimentFlagSource({
    peek: () => "near",
    expose: () => {
      exposures += 1;
      return "near";
    },
    hasLoaded: () => true,
    onChange: () => () => undefined,
  });
  useLocationStore.setState({
    permission: "granted",
    currentLocation: { latitude: 1.2803, longitude: 103.8451 },
  } as never);

  await openHome();
  preloadRoute(home, "SearchHome");
  await wait(1_200);
  assert.deepEqual(searchTraces(), { events: 0, intents: 0, taste: 0, recent: 0 });
  assert.equal(exposures, 0, "a press that never opens the page is not an exposure");

  await act(async () => home.navigate("SearchHome"));
  await wait(400);
  assert.equal(exposures, 1);
});
