import assert from "node:assert/strict";
import test from "node:test";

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
