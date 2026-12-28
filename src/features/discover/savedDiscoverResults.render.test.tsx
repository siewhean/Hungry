import "@/test/render/supabaseHost";

import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach } from "node:test";

import {
  discoverSnapshotKey,
  hydrateDiscoverSnapshot,
  peekHydratedDiscoverSnapshot,
  saveDiscoverSnapshot,
} from "@/features/discover/discoverSnapshotCache";
import { getDiscoverReadArgs } from "@/features/discover/discoverReadArgs";
import { clearCachedDiscoverFeed } from "@/features/discover/feedCache";
import { useDiscoverFeed } from "@/features/discover/useDiscoverFeed";
import { CatalogReadError, catalogProjectHost } from "@/lib/services/catalogReads";
import { publishCatalogInvalidation } from "@/lib/services/supabase/catalogInvalidationBus";
import {
  getServiceProvider,
  resetServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import { safeAsyncStorage } from "@/store/persistStorage";
import { useLocationStore } from "@/store/useLocationStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { VenueSummary } from "@/types/domain";

const venue = {
  id: "v1",
  name: "Ah Seng Fish Soup",
  buildingId: "b1",
  isOpen: true,
} as VenueSummary;
const savedFeed: DiscoveryLocationFeed = {
  venues: [venue],
  results: [
    { dish: { id: "d1", venueId: "v1", dietaryFlags: ["halal"], price: 5 }, score: 1 } as never,
  ],
};
const timeout = () => new CatalogReadError("statement timeout", "timeout", 500);

type Read = {
  resolve: (feed: DiscoveryLocationFeed) => void;
  reject: (error: unknown) => void;
};

function installReads(): Read[] {
  const reads: Read[] = [];
  const mock = getServiceProvider();
  setServiceProvider({
    ...mock,
    mode: "supabase",
    service: {
      ...mock.service,
      discovery: {
        ...mock.service.discovery,
        listDiscoveryFeedByLocation: () =>
          new Promise((resolve, reject) => reads.push({ resolve, reject })),
        enrichDiscoveryFeed: undefined,
        countVenuesInArea: async () => undefined,
      },
    },
  });
  return reads;
}

async function mountFeed() {
  let latest: ReturnType<typeof useDiscoverFeed> | undefined;
  function Probe() {
    latest = useDiscoverFeed();
    return null;
  }
  const view = await render(<Probe />);
  return { view, feed: () => latest as ReturnType<typeof useDiscoverFeed> };
}

const currentKey = () => discoverSnapshotKey(getDiscoverReadArgs(useLocationStore.getState()));

beforeEach(async () => {
  await enterScenario("user");
  clearCachedDiscoverFeed();
  useUIStore.setState({ isOffline: false });
  useLocationStore.setState({
    permission: "denied",
    currentLocation: { latitude: 1.2813, longitude: 103.8458 },
    manualCoordinate: undefined,
    manualLocation: undefined,
  });
});
afterEach(async () => {
  await cleanup();
  resetServiceProvider();
  clearCachedDiscoverFeed();
});

test("saved results show at once, marked as saved, with no diet claims, while Home still loads", async () => {
  saveDiscoverSnapshot(currentKey(), savedFeed);
  const reads = installReads();
  const { view, feed } = await mountFeed();
  await view.settle();

  assert.equal(feed().supabaseFeedVenues.length, 1);
  assert.equal(feed().supabaseDiscoveryFeed?.isFallback, true);
  assert.deepEqual(feed().supabaseFeedResults[0].dish.dietaryFlags, []);
  assert.equal(feed().supabaseFeedVenues[0].availabilityUnverified, true);
  assert.equal(feed().isSupabaseDiscoveryFeedLoading, true);
  assert.equal(reads.length, 1, "only the first page is read until it lands");

  await act(async () => reads[0].resolve({ ...savedFeed, venues: [{ ...venue, name: "Fresh" }] }));
  await view.settle();
  assert.equal(feed().supabaseFeedVenues[0].name, "Fresh");
  assert.notEqual(feed().supabaseDiscoveryFeed?.isFallback, true);
});

test("a server timeout on opening keeps the saved results instead of the error page", async () => {
  saveDiscoverSnapshot(currentKey(), savedFeed);
  const reads = installReads();
  const { view, feed } = await mountFeed();
  await act(async () => reads[0].reject(timeout()));
  await view.settle();

  assert.equal(feed().discoverLoadError, false);
  assert.equal(feed().supabaseFeedVenues.length, 1);
  assert.equal(feed().supabaseDiscoveryFeed?.isFallback, true);
});

test("a failed refresh minutes later keeps what was on screen, marked as saved", async (context) => {
  const start = Date.now();
  const clock = context.mock.method(Date, "now", () => start);
  const reads = installReads();
  const { view, feed } = await mountFeed();
  await act(async () => reads[0].resolve(savedFeed));
  await view.settle();
  clock.mock.mockImplementation(() => start + 5 * 60_000);
  await act(async () => {
    await feed().reloadDiscover();
  });
  await act(async () => reads[reads.length - 1].reject(timeout()));
  await view.settle();

  assert.equal(feed().discoverLoadError, false);
  assert.equal(feed().supabaseDiscoveryFeed?.isFallback, true);
});

test("saved results that finish loading from disk after Home opens are still used", async (context) => {
  const key = currentKey();
  let finishRead: (raw: string) => void = () => undefined;
  context.mock.method(
    safeAsyncStorage,
    "getItem",
    () => new Promise<string>((resolve) => (finishRead = resolve)),
  );
  installReads();
  const { view, feed } = await mountFeed();
  assert.equal(feed().supabaseDiscoveryFeed, null);
  await act(async () =>
    finishRead(JSON.stringify({ key, savedAt: Date.now() - 1000, feed: savedFeed })),
  );
  await view.settle();
  assert.equal(feed().supabaseFeedVenues.length, 1);
  assert.equal(feed().supabaseDiscoveryFeed?.isFallback, true);
});

test("saved results belong to one account and survive a restart of the session counter", async () => {
  useSessionStore.setState({ authenticatedUserId: "account-a" });
  const key = currentKey();
  // Signing in rotates the in-memory request scope; the saved copy must not depend on it.
  useSessionStore.setState({ isAuthenticated: false });
  useSessionStore.setState({ isAuthenticated: true });
  assert.equal(currentKey(), key);
  useSessionStore.setState({ authenticatedUserId: "account-b" });
  assert.notEqual(currentKey(), key);
});

test("clearing or an empty live answer removes the copy on disk too", async () => {
  const key = currentKey();
  saveDiscoverSnapshot(key, savedFeed);
  clearCachedDiscoverFeed();
  await hydrateDiscoverSnapshot();
  assert.equal(peekHydratedDiscoverSnapshot(key), undefined);

  saveDiscoverSnapshot(key, savedFeed);
  saveDiscoverSnapshot(key, { venues: [], results: [] });
  assert.equal(peekHydratedDiscoverSnapshot(key), undefined);
  await hydrateDiscoverSnapshot();
  assert.equal(peekHydratedDiscoverSnapshot(key), undefined);
});

test("an answer on its way when the catalog changes is not saved, so a failed refresh cannot show it", async (context) => {
  const start = Date.now();
  const clock = context.mock.method(Date, "now", () => start);
  const reads = installReads();
  const { view, feed } = await mountFeed();
  const key = currentKey();
  const saved = () => peekHydratedDiscoverSnapshot(key);

  // First page.
  publishCatalogInvalidation({ reason: "manual_revocation" });
  await act(async () => reads[0].resolve(savedFeed));
  await view.settle();
  assert.equal(saved(), undefined, "first page");

  // Full read, already sent when the catalog changes again.
  // It goes out when the phone is idle.
  await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  assert.equal(reads.length, 2);
  publishCatalogInvalidation({ reason: "manual_revocation" });
  await act(async () => reads[1].resolve(savedFeed));
  await view.settle();
  assert.equal(saved(), undefined, "full read");

  clock.mock.mockImplementation(() => start + 5 * 60_000);
  await act(async () => {
    await feed().reloadDiscover();
  });
  await act(async () => reads[2].reject(timeout()));
  await view.settle();
  assert.equal(feed().supabaseFeedVenues.length, 0, "the withdrawn stall does not come back");

  // A read sent after the change is saved as usual.
  await act(async () => {
    await feed().reloadDiscover();
  });
  await act(async () => reads[3].resolve(savedFeed));
  await view.settle();
  assert.ok(saved());
});

test("signing out removes the saved results", async () => {
  const key = currentKey();
  saveDiscoverSnapshot(key, savedFeed);
  useSessionStore.getState().clearSession();
  await hydrateDiscoverSnapshot();
  assert.equal(peekHydratedDiscoverSnapshot(key), undefined);
});

test("signing out removes an older version's saved copy, even if the delete fails", async (context) => {
  const legacyKey = `hungry:discover-snapshot:v1:${catalogProjectHost()}`;
  await safeAsyncStorage.setItem(legacyKey, "older copy");
  const remove = safeAsyncStorage.removeItem.bind(safeAsyncStorage);
  context.mock.method(safeAsyncStorage, "removeItem", async (name: string) => {
    await remove(name);
    if (name === legacyKey) throw new Error("storage unavailable");
  });

  useSessionStore.getState().signOut();

  assert.equal(await safeAsyncStorage.getItem(legacyKey), null);
  assert.equal(useSessionStore.getState().isAuthenticated, false);
});

/** A cold launch: nothing in memory, one copy on disk, and Supabase reports no session. */
async function coldLaunchCopy(owner: "guest" | "account-a") {
  useSessionStore.getState().clearSession();
  const key = JSON.stringify([owner, ...JSON.parse(currentKey()).slice(1)]);
  clearCachedDiscoverFeed();
  const storageKey = `hungry:discover-snapshot:v2:${catalogProjectHost()}`;
  await safeAsyncStorage.setItem(
    storageKey,
    JSON.stringify({ key, savedAt: Date.now() - 1000, feed: savedFeed }),
  );
  return { key, storageKey };
}
const launchWithNoSession = () =>
  useSessionStore.getState().applyAuthStateFromSession({ isAuthenticated: false, userId: null });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a guest's saved results survive a launch with no session and are shown", async () => {
  const { storageKey } = await coldLaunchCopy("guest");
  launchWithNoSession();
  await flush();
  assert.ok(await safeAsyncStorage.getItem(storageKey));

  installReads();
  const { view, feed } = await mountFeed();
  await view.settle();
  assert.equal(feed().supabaseFeedVenues.length, 1);
});

test("an account's saved results do not survive a launch with no session", async () => {
  for (const restore of ["none", "before", "after"]) {
    const { key, storageKey } = await coldLaunchCopy("account-a");
    const early = restore === "before" ? hydrateDiscoverSnapshot() : undefined;
    launchWithNoSession();
    const late = restore === "after" ? hydrateDiscoverSnapshot() : undefined;
    await Promise.all([early, late]);
    await flush();
    assert.equal(await safeAsyncStorage.getItem(storageKey), null, restore);
    assert.equal(peekHydratedDiscoverSnapshot(key), undefined, restore);
  }
});

test("a late answer for a signed-out account is not saved", async () => {
  const { key, storageKey } = await coldLaunchCopy("account-a");
  await safeAsyncStorage.removeItem(storageKey);
  saveDiscoverSnapshot(key, savedFeed);
  await flush();
  assert.equal(await safeAsyncStorage.getItem(storageKey), null);
  assert.equal(peekHydratedDiscoverSnapshot(key), undefined);
});

test("signing out still removes a guest's saved results", async () => {
  const { storageKey } = await coldLaunchCopy("guest");
  useSessionStore.getState().signOut();
  await flush();
  assert.equal(await safeAsyncStorage.getItem(storageKey), null);
});
