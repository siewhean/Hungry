import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import {
  clearFeaturedStallsCache,
  usePhotoRichStallSpotlight,
} from "@/features/discover/usePhotoRichStallSpotlight";
import { dishes, venues, userProfile } from "@/lib/services/mock/data";
import { getHungryService } from "@/lib/services/serviceProvider";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

test("a changed feed immediately drops the old menu and a failed refresh uses local dishes alone", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listDishesForVenues;
  const venue = { ...venues[0]!, imageUrl: undefined };
  const menu = dishes.slice(0, 5).map((dish, index) => ({
    ...dish,
    venueId: venue.id,
    imageUrl: `https://cdn.example.com/${index}.jpg`,
    gallery: [],
    mediaRightsStatus: "brand_official",
    heroEligible: true,
  }));
  let calls = 0;
  discovery.listDishesForVenues = async () => {
    if (++calls > 1) throw new Error("network failure");
    return { [venue.id]: menu };
  };
  const counts: number[] = [];
  function Probe({ feedKey, localCount = 4 }: { feedKey: string; localCount?: number }) {
    const cards = usePhotoRichStallSpotlight({
      venues: [venue],
      repositoryLookup: { listDishesByVenue: () => menu.slice(0, localCount) },
      dietaryPreferences: [],
      feedKey,
      isSupabaseDataSource: true,
      enabled: true,
    });
    counts.push(cards.length);
    return null;
  }
  try {
    const view = await render(<Probe feedKey="first" />);
    await view.settle();
    assert.equal(counts.at(-1), 1);
    await view.rerender(<Probe feedKey="first" />);
    assert.equal(calls, 1);
    counts.length = 0;
    await view.rerender(<Probe feedKey="second" />);
    await view.rerender(<Probe feedKey="first" />);
    assert.equal(calls, 3);
    assert.ok(counts.length >= 2 && counts.every((count) => count === 0));
    await view.rerender(<Probe feedKey="first" localCount={5} />);
    assert.equal(counts.at(-1), 1);
  } finally {
    discovery.listDishesForVenues = original;
  }
});

test("Featured rotates on refresh, scopes cached results and drops obsolete menus immediately", async () => {
  clearFeaturedStallsCache();
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  const pool = venues
    .slice(0, 2)
    .map((venue) => ({ ...venue, imageUrl: undefined, distanceMeters: 200 }));
  const menus = Object.fromEntries(
    pool.map((venue) => [
      venue.id,
      dishes.slice(0, 5).map((dish, index) => ({
        ...dish,
        venueId: venue.id,
        mediaRightsStatus: "brand_official",
        heroEligible: true,
        imageUrl: `https://cdn.example.com/${venue.id}-${index}.jpg`,
        gallery: [],
      })),
    ]),
  );
  let calls = 0;
  discovery.listFeaturedStallsNearby = async () => {
    calls++;
    return { venues: pool, dishesByVenueId: menus };
  };
  const observed: (string | undefined)[] = [];
  function Probe({
    epoch = 0,
    id = userProfile.id,
    lat = 1.32,
    restricted = false,
  }: {
    epoch?: number;
    id?: string;
    lat?: number;
    restricted?: boolean;
  }) {
    const cards = usePhotoRichStallSpotlight({
      venues: pool,
      repositoryLookup: { listDishesByVenue: () => [] },
      dietaryPreferences: restricted ? ["vegetarian"] : [],
      feedKey: "same",
      isSupabaseDataSource: true,
      enabled: true,
      gps: { latitude: lat, longitude: 103.83 },
      limit: 1,
      profile: { ...userProfile, id },
      refreshEpoch: epoch,
    });
    observed.push(cards[0]?.id);
    return null;
  }
  try {
    const view = await render(<Probe />);
    await view.settle();
    const first = observed.at(-1);
    assert.ok(first);
    await view.rerender(<Probe />);
    assert.equal(calls, 1);
    assert.equal(observed.at(-1), first);
    await view.rerender(<Probe epoch={1} />);
    await view.settle();
    assert.ok(observed.at(-1));
    assert.notEqual(observed.at(-1), first);
    assert.equal(calls, 2);
    for (const [index, next] of [{}, { lat: 1.35 }, { lat: 1.35, restricted: true }].entries()) {
      observed.length = 0;
      await view.rerender(<Probe epoch={1} id="second" {...next} />);
      await view.settle();
      assert.equal(observed[0], undefined);
      assert.equal(calls, index + 3);
    }
    assert.equal(observed.at(-1), undefined);
  } finally {
    discovery.listFeaturedStallsNearby = original;
    clearFeaturedStallsCache();
  }
});
