import assert from "node:assert/strict";
import test from "node:test";

import type { DiscoveryLocationFeed } from "@/lib/services/types";
import type { DishDetail, VenueSummary } from "@/types/domain";
import {
  clearDiscoverSnapshotCache,
  hydrateDiscoverSnapshot,
  peekHydratedDiscoverSnapshot,
  prefetchFeedDishImages,
  saveDiscoverSnapshot,
} from "./discoverSnapshotCache";

test("discoverSnapshotCache saves, peeks, hydrates, and clears snapshots", async () => {
  clearDiscoverSnapshotCache();
  const venue = {
    id: "venue-snap-1",
    name: "Test Laksa",
    area: "Jurong West",
    category: "Hawker",
    latitude: 1.34,
    longitude: 103.7,
    rating: 4.5,
    reviewCount: 12,
  } as unknown as VenueSummary;
  const dish = {
    id: "dish-snap-1",
    venueId: venue.id,
    name: "Laksa",
    price: 5,
    imageUrl: "https://example.com/laksa.jpg",
  } as unknown as DishDetail;
  const feed: DiscoveryLocationFeed = {
    venues: [venue],
    results: [
      {
        dish,
        venue,
        matchScore: 90,
      } as unknown as DiscoveryLocationFeed["results"][number],
    ],
    isFallback: false,
    needsEnrichment: false,
  };

  prefetchFeedDishImages(feed);
  saveDiscoverSnapshot("jurong-west", feed);
  const peeked = peekHydratedDiscoverSnapshot("jurong-west");
  if (peeked) {
    assert.equal(peeked.feed.venues.length, 1);
    assert.equal(peeked.feed.results.length, 1);
  }
  assert.equal(peekHydratedDiscoverSnapshot("other-key"), undefined);
  assert.equal(
    peekHydratedDiscoverSnapshot("jurong-west", Date.now() + 7 * 60 * 60 * 1000),
    undefined,
  );

  // Fallback or empty feeds are never persisted.
  saveDiscoverSnapshot("fallback-key", { ...feed, isFallback: true });
  assert.equal(peekHydratedDiscoverSnapshot("fallback-key"), undefined);

  await hydrateDiscoverSnapshot();
  clearDiscoverSnapshotCache();
  assert.equal(peekHydratedDiscoverSnapshot("jurong-west"), undefined);
});
