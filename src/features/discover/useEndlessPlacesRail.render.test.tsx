import assert from "node:assert/strict";
import test, { afterEach, mock } from "node:test";

import { useEndlessPlacesRail } from "@/features/discover/useEndlessPlacesRail";
import { ENDLESS_ERROR_RETRY_COOLDOWN_MS } from "@/features/discover/useEndlessDishRail";
import type { CatalogPlace } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { cleanup, render, settle } from "@/test/render";

const HERE = { latitude: 1.3376, longitude: 103.6973 };
const service = getCatalogRawService();
const original = service.listPlaces;
const originalConsoleError = console.error;

afterEach(async () => {
  await cleanup();
  service.listPlaces = original;
  console.error = originalConsoleError;
  mock.timers.reset();
});

const place = (id: string) => ({ id, name: `Place ${id}`, venueCount: 3 }) as CatalogPlace;

async function mount(coordinate: typeof HERE | null) {
  let latest: ReturnType<typeof useEndlessPlacesRail> | undefined;
  function Probe() {
    latest = useEndlessPlacesRail(coordinate);
    return null;
  }
  await render(<Probe />);
  await settle();
  return () => latest!;
}

test("food directories start with 3 km, then add each wider ring's new places once", async () => {
  const radii: (number | undefined)[] = [];
  service.listPlaces = async (request) => {
    radii.push(request.radiusMeters);
    return radii.length === 1 ? [place("a")] : [place("a"), place(`r${request.radiusMeters}`)];
  };
  const rail = await mount(HERE);
  assert.deepEqual(radii, [3000]);
  assert.equal(rail().nextRingLabel, "Further out · 3–6 km");
  for (let i = 0; i < 5; i += 1) {
    rail().loadMore();
    await settle();
  }
  assert.deepEqual(radii, [3000, 6000, 12000, 25000]);
  assert.deepEqual(
    rail().places.map(({ id }) => id),
    ["a", "r6000", "r12000", "r25000"],
  );
  assert.equal(rail().hasMore, false);
  assert.equal(rail().nextRingLabel, undefined);
});

test("a failed first ring is asked for again, not skipped, and only after a pause", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-27T12:00:00+08:00") });
  console.error = () => undefined;
  const radii: (number | undefined)[] = [];
  service.listPlaces = async (request) => {
    radii.push(request.radiusMeters);
    if (radii.length === 1) throw new Error("offline");
    return [place("a")];
  };
  const rail = await mount(HERE);
  rail().loadMore();
  await settle();
  assert.deepEqual(radii, [3000], "no retry loop");
  mock.timers.setTime(Date.now() + ENDLESS_ERROR_RETRY_COOLDOWN_MS);
  rail().loadMore();
  await settle();
  assert.deepEqual(radii, [3000, 3000]);
  assert.deepEqual(
    rail().places.map(({ id }) => id),
    ["a"],
  );
});

test("without a place to search around nothing is read", async () => {
  let reads = 0;
  service.listPlaces = async () => {
    reads += 1;
    return [];
  };
  const rail = await mount(null);
  rail().loadMore();
  await settle();
  assert.equal(reads, 0);
  assert.equal(rail().hasMore, false);
});
