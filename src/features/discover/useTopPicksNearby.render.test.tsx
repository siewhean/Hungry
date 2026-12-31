import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { act } from "react";

import { clearTopPicksNearbyCache, topPicksCache } from "@/features/discover/topPicksNearbyCache";
import { useTopPicksNearby } from "@/features/discover/useTopPicksNearby";
import { CatalogReadError } from "@/lib/services/catalogReads";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";
import { cleanup, render, settle } from "@/test/render";

const HERE = { latitude: 1.3376, longitude: 103.6973 };
const NO_NEEDS = [] as const;
const discovery = getHungryService().discovery;
const original = discovery.listTopPicksNearby;
const originalConsoleError = console.error;

beforeEach(clearTopPicksNearbyCache);
afterEach(async () => {
  await cleanup();
  discovery.listTopPicksNearby = original;
  console.error = originalConsoleError;
});

const feed = (extra: Partial<DiscoveryLocationFeed> = {}): DiscoveryLocationFeed => ({
  venues: [],
  results: [],
  ...extra,
});

async function mount(gps: typeof HERE | undefined) {
  let latest: ReturnType<typeof useTopPicksNearby> | undefined;
  const now = Date.now();
  function Probe() {
    latest = useTopPicksNearby({
      enabled: true,
      now,
      accountId: "me",
      refreshEpoch: 0,
      gps,
      slot: "lunch",
      dietaryFlags: NO_NEEDS,
      maxPrice: 12,
    });
    return null;
  }
  await render(<Probe />);
  await settle();
  return () => latest!;
}

test("picks are read once for a spot and meal, and again only when asked", async () => {
  let reads = 0;
  discovery.listTopPicksNearby = async () => {
    reads += 1;
    return feed();
  };
  const first = await mount(HERE);
  assert.ok(first().feed);
  assert.equal(first().loading, false);
  await cleanup();
  const again = await mount(HERE);
  assert.ok(again().feed);
  assert.equal(reads, 1, "the saved answer is used");
  await act(async () => again().reload());
  await settle();
  assert.equal(reads, 2);
});

test("a half read answer is shown but not kept", async () => {
  let reads = 0;
  discovery.listTopPicksNearby = async () => {
    reads += 1;
    return feed({ needsEnrichment: true });
  };
  assert.equal((await mount(HERE))().feed?.needsEnrichment, true);
  await cleanup();
  await mount(HERE);
  assert.equal(reads, 2);
});

test("a failed read ends the wait, and a signed out one also blocks the fallback", async () => {
  console.error = () => undefined;
  discovery.listTopPicksNearby = async () => {
    throw new CatalogReadError("down", "server");
  };
  const failed = await mount(HERE);
  assert.deepEqual([failed().loading, failed().feed, failed().blocked], [false, undefined, false]);
  await cleanup();
  discovery.listTopPicksNearby = async () => {
    throw new CatalogReadError("signed out", "auth");
  };
  assert.equal((await mount(HERE))().blocked, true);
});

test("without a GPS fix nothing is read and nothing is waited for", async () => {
  discovery.listTopPicksNearby = async () => assert.fail("no read");
  assert.equal((await mount(undefined))().loading, false);
});

test("signing out forgets the saved picks, so the next read asks again", async () => {
  let reads = 0;
  discovery.listTopPicksNearby = async () => {
    reads += 1;
    return feed();
  };
  await mount(HERE);
  await cleanup();
  assert.equal(topPicksCache.size, 1, "the hook saves into the cache that sign-out clears");
  useSessionStore.getState().signOut();
  assert.equal(topPicksCache.size, 0);
  await mount(HERE);
  assert.equal(reads, 2);
});
