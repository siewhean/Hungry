import "@/test/render/supabaseHost";

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { AccessibilityInfo } from "react-native";

import { getDiscoverReadArgs } from "@/features/discover/discoverReadArgs";
import {
  clearDiscoverSnapshotCache,
  discoverSnapshotKey,
  peekHydratedDiscoverSnapshot,
  saveDiscoverSnapshot,
} from "@/features/discover/discoverSnapshotCache";
import { clearCachedDiscoverFeed } from "@/features/discover/feedCache";
import { DISCOVER_FIRST_PAGE_LIMIT } from "@/features/discover/bites";
import {
  getServiceProvider,
  resetServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import { useLocationStore } from "@/store/useLocationStore";
import { useMerchantStore } from "@/store/useMerchantStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, createFakeNavigation, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import { SplashScreen } from "./SplashScreen";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function installLiveProvider() {
  const firstPage = deferred<DiscoveryLocationFeed | undefined>();
  const mock = getServiceProvider();
  setServiceProvider({
    ...mock,
    mode: "supabase",
    service: {
      ...mock.service,
      discovery: {
        ...mock.service.discovery,
        listDiscoveryFeedByLocation: (request) =>
          request.limit === DISCOVER_FIRST_PAGE_LIMIT
            ? firstPage.promise
            : new Promise<DiscoveryLocationFeed | undefined>(() => undefined),
        countVenuesInArea: () => new Promise<number | undefined>(() => undefined),
      },
    },
  });
  return firstPage;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const resets = (navigation: ReturnType<typeof createFakeNavigation>) =>
  navigation.calls.filter((call) => call.method === "reset");

beforeEach(async () => {
  await enterScenario("user");
  useSessionStore.setState({ isAuthReady: true, hasHydrated: true });
});

afterEach(async () => {
  clearCachedDiscoverFeed();
  clearDiscoverSnapshotCache();
  useUIStore.setState({ isOffline: false });
  useMerchantStore.setState({ merchantModeRestore: "none" });
  resetServiceProvider();
  await cleanup();
});

test("a signed-in diner warms one first page but leaves Splash without waiting for it", async () => {
  const firstPage = installLiveProvider();
  const navigation = createFakeNavigation();
  const view = await renderScreen(SplashScreen as never, { name: "Splash", navigation });
  await wait(900);
  await view.settle();
  assert.deepEqual(
    resets(navigation).map((call) => call.args[0]),
    [
      {
        index: 0,
        routes: [{ name: "MainTabs", params: { screen: "Home" } }],
      },
    ],
  );

  firstPage.resolve({ venues: [], results: [] });
  await view.settle();
  assert.equal(resets(navigation).length, 1);
});

test("a remembered route to a screen that no longer exists falls through to Home", async () => {
  for (const returnRoute of [
    { name: "CatalogRawDetail", params: { kind: "dish", id: "d1" } },
    "CatalogRawDetail",
  ]) {
    installLiveProvider();
    useSessionStore.setState({ returnRoute });
    const navigation = createFakeNavigation();
    const view = await renderScreen(SplashScreen as never, { name: "Splash", navigation });
    await wait(900);
    await view.settle();
    // The fake navigation never unmounts Splash, so clearing the route resets to Home again.
    assert.ok(resets(navigation).length >= 1);
    for (const call of resets(navigation)) {
      assert.deepEqual(call.args[0], {
        index: 0,
        routes: [{ name: "MainTabs", params: { screen: "Home" } }],
      });
    }
    assert.equal(useSessionStore.getState().returnRoute, undefined);
    await cleanup();
    clearCachedDiscoverFeed();
    resetServiceProvider();
  }
});

const HOME = { index: 0, routes: [{ name: "MainTabs", params: { screen: "Home" } }] };

async function saveHomeResults(area?: string) {
  const args = getDiscoverReadArgs(useLocationStore.getState());
  const key = discoverSnapshotKey(area ? { ...args, areaName: area } : args);
  const venue = await getServiceProvider().service.discovery.getVenue("venue-tian-tian");
  assert.ok(venue);
  saveDiscoverSnapshot(key, { venues: [venue], results: [] });
  assert.ok(peekHydratedDiscoverSnapshot(key), "the results are saved");
}

const logoOpacity = (root: ParentNode) =>
  Number((root.querySelector('[aria-label="Hungry logo"]') as HTMLElement).style.opacity);

async function openSplash() {
  installLiveProvider();
  const navigation = createFakeNavigation();
  const view = await renderScreen(SplashScreen as never, { name: "Splash", navigation });
  return { navigation, view };
}

test("saved Home results open Home at once, before the logo has started to show", async () => {
  await saveHomeResults();
  const { navigation, view } = await openSplash();
  await wait(60);
  await view.settle();
  assert.deepEqual(
    resets(navigation).map((call) => call.args[0]),
    [HOME],
  );
  assert.equal(logoOpacity(view.container), 0, "no half-drawn logo flashes by");
});

for (const [why, arrange] of [
  ["no saved results", async () => undefined],
  ["saved results for another area only", () => saveHomeResults("Somewhere else")],
  [
    "no connection, when Home does not open on saved results",
    async () => {
      await saveHomeResults();
      useUIStore.setState({ isOffline: true });
    },
  ],
  [
    "another page to return to",
    async () => {
      await saveHomeResults();
      useSessionStore.setState({ returnRoute: "Saved" });
    },
  ],
  [
    "a remembered merchant mode",
    async () => {
      await saveHomeResults();
      useMerchantStore.setState({ merchantModeRestore: "restore" });
    },
  ],
] as const) {
  test(`the splash keeps its short minimum and its logo with ${why}`, async () => {
    await arrange();
    const { navigation, view } = await openSplash();
    await wait(300);
    await view.settle();
    assert.equal(resets(navigation).length, 0);
    assert.ok(logoOpacity(view.container) > 0, "the logo is showing");
    await wait(500);
    await view.settle();
    assert.ok(resets(navigation).length >= 1);
  });
}

test("Reduce Motion still shows the finished logo at once, unless saved results open Home first", async (t) => {
  t.mock.method(AccessibilityInfo, "isReduceMotionEnabled", async () => true);
  const slow = await openSplash();
  await wait(60);
  await slow.view.settle();
  assert.equal(logoOpacity(slow.view.container), 1);
  assert.equal(resets(slow.navigation).length, 0);
  await cleanup();
  clearCachedDiscoverFeed();
  resetServiceProvider();

  await saveHomeResults();
  const fast = await openSplash();
  await wait(60);
  await fast.view.settle();
  assert.equal(resets(fast.navigation).length, 1);
  assert.equal(logoOpacity(fast.view.container), 0);
});

test("Reviews is still warmed after Home's first page when the splash left early", async (t) => {
  await saveHomeResults();
  const firstPage = installLiveProvider();
  const reviews = t.mock.method(
    getServiceProvider().service.reviews,
    "listRecentReviewsPage",
    async () => ({ reviews: [] }) as never,
  );
  const navigation = createFakeNavigation();
  const view = await renderScreen(SplashScreen as never, { name: "Splash", navigation });
  await wait(60);
  await view.settle();
  assert.equal(resets(navigation).length, 1);
  await view.unmount();
  assert.equal(reviews.mock.callCount(), 0, "Reviews waits for Home's first page");
  firstPage.resolve({ venues: [], results: [] });
  await wait(20);
  assert.equal(reviews.mock.callCount(), 1);
});
