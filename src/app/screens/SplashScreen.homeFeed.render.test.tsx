import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { clearCachedDiscoverFeed } from "@/features/discover/feedCache";
import { DISCOVER_FIRST_PAGE_LIMIT } from "@/features/discover/bites";
import {
  getServiceProvider,
  resetServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";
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
