import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import type { DiscoveryLocationFeed } from "@/lib/services/types";

// The project host is read when the module loads, so it is set before the imports below.
process.env.EXPO_PUBLIC_SUPABASE_URL = "https://catalog.example.test";
process.env.HUNGRY_DISABLE_ASYNC_STORAGE = "1";
process.env.HUNGRY_DISABLE_SECURE_STORE = "1";

const STORAGE_KEY = "hungry:discover-snapshot:v2:catalog.example.test";
const LEGACY_KEY = "hungry:discover-snapshot:v1:catalog.example.test";
const HOUR_MS = 60 * 60 * 1000;

const entry = (index: number) => ({
  dish: { id: `dish-${index}`, venueId: `venue-${index}`, name: `Dish ${index}` },
  venue: { id: `venue-${index}` },
});

const feedOf = (count: number) =>
  ({
    venues: Array.from({ length: count }, (_, index) => ({ id: `venue-${index}` })),
    results: Array.from({ length: count }, (_, index) => entry(index)),
    isFallback: false,
    needsEnrichment: false,
  }) as unknown as DiscoveryLocationFeed;

async function load() {
  const cache = await import("./discoverSnapshotCache");
  const { safeAsyncStorage } = await import("@/store/persistStorage");
  return { cache, storage: safeAsyncStorage };
}

test("the first restore removes an older version's copy without showing it", async (context) => {
  const { cache, storage } = await load();
  const copy = (key: string) => JSON.stringify({ key, savedAt: Date.now(), feed: feedOf(1) });
  await storage.setItem(LEGACY_KEY, copy("older"));
  await storage.setItem(STORAGE_KEY, copy("current"));
  // The delete reports a failure: the restore carries on all the same.
  const remove = storage.removeItem.bind(storage);
  context.mock.method(storage, "removeItem", async (name: string) => {
    await remove(name);
    if (name === LEGACY_KEY) throw new Error("storage unavailable");
  });

  await cache.hydrateDiscoverSnapshot();

  assert.equal(await storage.getItem(LEGACY_KEY), null);
  assert.equal(cache.peekHydratedDiscoverSnapshot("older"), undefined);
  assert.ok(cache.peekHydratedDiscoverSnapshot("current"));
});

test("a saved feed is cut to 40 dishes on disk and read back after a restart", async () => {
  const { cache, storage } = await load();
  cache.clearDiscoverSnapshotCache();
  cache.saveDiscoverSnapshot("jurong-west", feedOf(45));

  const peeked = cache.peekHydratedDiscoverSnapshot("jurong-west");
  assert.equal(peeked?.feed.results.length, 40);
  assert.equal(peeked?.feed.venues.length, 40);

  await new Promise((resolve) => setImmediate(resolve));
  const saved = await storage.getItem(STORAGE_KEY);
  assert.ok(saved, "the snapshot is on disk");

  // A restart: nothing in memory, only what the disk holds.
  cache.clearDiscoverSnapshotCache();
  await storage.setItem(STORAGE_KEY, saved);
  assert.equal(cache.peekHydratedDiscoverSnapshot("jurong-west"), undefined);
  await Promise.all([cache.hydrateDiscoverSnapshot(), cache.hydrateDiscoverSnapshot()]);
  assert.equal(cache.peekHydratedDiscoverSnapshot("jurong-west")?.feed.results.length, 40);
});

test("a snapshot that is old, broken or empty on disk is ignored", async () => {
  const { cache, storage } = await load();
  const snapshots = {
    old: JSON.stringify({ key: "k", savedAt: Date.now() - 7 * HOUR_MS, feed: feedOf(1) }),
    broken: "{not json",
    empty: JSON.stringify({ key: "k", savedAt: Date.now(), feed: feedOf(0) }),
  };
  for (const [name, value] of Object.entries(snapshots)) {
    cache.clearDiscoverSnapshotCache();
    await storage.setItem(STORAGE_KEY, value);
    await cache.hydrateDiscoverSnapshot();
    assert.equal(cache.peekHydratedDiscoverSnapshot("k"), undefined, name);
  }
});

const areaKey = (owner: string) => JSON.stringify([owner, "Jurong West"]);
const diskCopy = (owner: string) =>
  JSON.stringify({ key: areaKey(owner), savedAt: Date.now(), feed: feedOf(1) });

test("an empty live answer removes the older copy for that area", async () => {
  const { cache, storage } = await load();
  cache.saveDiscoverSnapshot("jurong-west", feedOf(1));
  cache.saveDiscoverSnapshot("jurong-west", feedOf(0));

  assert.equal(cache.peekHydratedDiscoverSnapshot("jurong-west"), undefined);
  assert.equal(await storage.getItem(STORAGE_KEY), null);
});

/** Disk reads wait until `finish` is called, as on a cold start with slow storage. */
async function holdDiskReads(context: TestContext) {
  const { storage } = await load();
  const read = storage.getItem.bind(storage);
  let finish: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (finish = resolve));
  const mocked = context.mock.method(storage, "getItem", async (name: string) => {
    const value = await read(name);
    await held;
    return value;
  });
  return async () => {
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    mocked.mock.restore();
  };
}

test("an empty live answer removes the area's copy even before the disk is read", async (context) => {
  const { cache, storage } = await load();
  const key = areaKey("guest");
  for (const reading of [true, false]) {
    cache.clearDiscoverSnapshotCache();
    await storage.setItem(STORAGE_KEY, diskCopy("guest"));
    const finishReads = await holdDiskReads(context);
    if (reading) void cache.hydrateDiscoverSnapshot();
    cache.saveDiscoverSnapshot(key, feedOf(0));
    await finishReads();

    await cache.hydrateDiscoverSnapshot();
    assert.equal(cache.peekHydratedDiscoverSnapshot(key), undefined, `reading: ${reading}`);
    assert.equal(await storage.getItem(STORAGE_KEY), null, `reading: ${reading}`);
  }

  // The area has stalls again: its new copy is kept and comes back after a restart.
  cache.saveDiscoverSnapshot(key, feedOf(1));
  assert.ok(cache.peekHydratedDiscoverSnapshot(key));
  assert.ok(await storage.getItem(STORAGE_KEY));
});

test("an empty live answer for one area leaves another area's copy alone", async (context) => {
  const { cache, storage } = await load();
  cache.clearDiscoverSnapshotCache();
  await storage.setItem(STORAGE_KEY, diskCopy("guest"));
  const finishReads = await holdDiskReads(context);
  const reading = cache.hydrateDiscoverSnapshot();
  cache.saveDiscoverSnapshot(JSON.stringify(["guest", "Bishan"]), feedOf(0));
  await finishReads();
  await reading;

  assert.ok(cache.peekHydratedDiscoverSnapshot(areaKey("guest")));
  assert.ok(await storage.getItem(STORAGE_KEY));
});

test("the splash read does not save an answer the catalog withdrew while it was on its way", async () => {
  const { cache } = await load();
  const { clearCachedDiscoverFeed } = await import("./feedCache");
  const { getDiscoverReadArgs } = await import("./discoverReadArgs");
  const { warmHomeFeed } = await import("./warmHomeFeed");
  const { useLocationStore } = await import("@/store/useLocationStore");
  const provider = await import("@/lib/services/serviceProvider");
  const mock = provider.getServiceProvider();
  const answers: ((feed: DiscoveryLocationFeed) => void)[] = [];
  provider.setServiceProvider({
    ...mock,
    mode: "supabase",
    service: {
      ...mock.service,
      discovery: {
        ...mock.service.discovery,
        listDiscoveryFeedByLocation: () => new Promise((resolve) => answers.push(resolve)),
      },
    },
  });
  try {
    clearCachedDiscoverFeed();
    const key = cache.discoverSnapshotKey(getDiscoverReadArgs(useLocationStore.getState()));
    const early = warmHomeFeed();
    await new Promise((resolve) => setImmediate(resolve));
    clearCachedDiscoverFeed();
    answers[0](feedOf(1));
    await early;
    assert.equal(cache.peekHydratedDiscoverSnapshot(key), undefined);

    const later = warmHomeFeed();
    await new Promise((resolve) => setImmediate(resolve));
    answers[1](feedOf(1));
    await later;
    assert.ok(cache.peekHydratedDiscoverSnapshot(key), "a read sent afterwards is saved");
  } finally {
    provider.resetServiceProvider();
    clearCachedDiscoverFeed();
  }
});

test("a copy too old to show is removed from disk", async () => {
  const { cache, storage } = await load();
  cache.clearDiscoverSnapshotCache();
  const old = { key: areaKey("account-a"), savedAt: Date.now() - 7 * HOUR_MS, feed: feedOf(1) };
  await storage.setItem(STORAGE_KEY, JSON.stringify(old));
  await cache.hydrateDiscoverSnapshot();
  assert.equal(await storage.getItem(STORAGE_KEY), null);
});

test("signing in and saving during the no-session cleanup keeps the new copy", async (context) => {
  const { cache, storage } = await load();
  const { useSessionStore } = await import("@/store/useSessionStore");
  const cases = {
    "another account's copy": diskCopy("account-a"),
    "unreadable copy": "{not json",
    "nothing on disk": null,
  };
  for (const [name, value] of Object.entries(cases)) {
    useSessionStore.setState({ authenticatedUserId: null });
    cache.clearDiscoverSnapshotCache();
    if (value) await storage.setItem(STORAGE_KEY, value);
    const finishReads = await holdDiskReads(context);
    const cleanup = cache.clearAccountDiscoverSnapshot();
    useSessionStore.setState({ authenticatedUserId: "account-b" });
    cache.saveDiscoverSnapshot(areaKey("account-b"), feedOf(2));
    await finishReads();
    await cleanup;

    assert.ok(cache.peekHydratedDiscoverSnapshot(areaKey("account-b")), name);
    assert.match(String(await storage.getItem(STORAGE_KEY)), /account-b/, name);
  }
  useSessionStore.setState({ authenticatedUserId: null });
  cache.clearDiscoverSnapshotCache();
});

test("signing back in during the no-session cleanup keeps that account's own copy", async (context) => {
  const { cache, storage } = await load();
  const { useSessionStore } = await import("@/store/useSessionStore");
  cache.clearDiscoverSnapshotCache();
  await storage.setItem(STORAGE_KEY, diskCopy("account-a"));
  const finishReads = await holdDiskReads(context);
  const cleanup = cache.clearAccountDiscoverSnapshot();
  useSessionStore.setState({ authenticatedUserId: "account-a" });
  await finishReads();
  await cleanup;
  assert.ok(await storage.getItem(STORAGE_KEY));
  useSessionStore.setState({ authenticatedUserId: null });
  cache.clearDiscoverSnapshotCache();
});

test("with no session a guest's copy stays, on disk and in memory", async () => {
  const { cache, storage } = await load();
  cache.clearDiscoverSnapshotCache();
  await storage.setItem(STORAGE_KEY, diskCopy("guest"));

  await cache.clearAccountDiscoverSnapshot();
  assert.ok(await storage.getItem(STORAGE_KEY), "kept while only on disk");

  await cache.hydrateDiscoverSnapshot();
  await cache.clearAccountDiscoverSnapshot();
  assert.ok(await storage.getItem(STORAGE_KEY));
  assert.ok(cache.peekHydratedDiscoverSnapshot(areaKey("guest")));
});

test("with no session a copy that is not a guest's is removed", async () => {
  const { cache, storage } = await load();
  const cases = {
    "account copy only on disk": { value: diskCopy("account-a"), restore: false },
    "account copy in memory": { value: diskCopy("account-a"), restore: true },
    "unreadable copy": { value: "{not json", restore: false },
  };
  for (const [name, { value, restore }] of Object.entries(cases)) {
    cache.clearDiscoverSnapshotCache();
    await storage.setItem(STORAGE_KEY, value);
    if (restore) {
      await cache.hydrateDiscoverSnapshot();
      assert.ok(cache.peekHydratedDiscoverSnapshot(areaKey("account-a")), name);
    }

    await cache.clearAccountDiscoverSnapshot();

    assert.equal(await storage.getItem(STORAGE_KEY), null, name);
    assert.equal(cache.peekHydratedDiscoverSnapshot(areaKey("account-a")), undefined, name);
  }
});
