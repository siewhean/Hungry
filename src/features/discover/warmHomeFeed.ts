import { DISCOVER_FIRST_PAGE_LIMIT } from "@/features/discover/bites";
import { getDiscoverReadArgs } from "@/features/discover/discoverReadArgs";
import {
  discoverSnapshotGeneration,
  discoverSnapshotKey,
  hydrateDiscoverSnapshot,
  peekHydratedDiscoverSnapshot,
  prefetchFeedDishImages,
  saveDiscoverSnapshot,
} from "@/features/discover/discoverSnapshotCache";
import { readDiscoverFirstPage } from "@/features/discover/feedCache";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import { catalogRequestScope, requireCurrentCatalogScope } from "@/lib/services/catalogReads";
import { useLocationStore } from "@/store/useLocationStore";
import { useUIStore } from "@/store/useUIStore";

type ReadArgs = ReturnType<typeof getDiscoverReadArgs>;

export function discoverFirstPageKey(scope: string, args: ReadArgs): string {
  return JSON.stringify([
    scope,
    args.areaName ?? null,
    args.geoCellLatitude,
    args.geoCellLongitude,
    args.radiusMeters,
  ]);
}

/** Splash and Home share a single 10-stall request, including its recently settled result. */
export function loadDiscoverFirstPage(scope: string, args: ReadArgs, fresh = false) {
  const discovery = getHungryService().discovery;
  return readDiscoverFirstPage(
    discoverFirstPageKey(scope, args),
    async () => {
      requireCurrentCatalogScope(scope);
      // A smaller GPS preview bounds the server's spatial candidate scan. Home
      // still requests the complete radius once the first stalls are visible.
      // A named area has its own server-side centre and matching rules.
      const radius = args.areaName ? args.radiusMeters : Math.min(args.radiusMeters, 300);
      const read = (radiusMeters: number) =>
        discovery.listDiscoveryFeedByLocation({
          areaName: args.areaName,
          lat: args.geoCellLatitude,
          lng: args.geoCellLongitude,
          radiusMeters,
          limit: DISCOVER_FIRST_PAGE_LIMIT,
          deferEnrichment: true,
        });
      const feed = await read(radius);
      requireCurrentCatalogScope(scope);
      if (!feed || radius === args.radiusMeters || feed.venues.length || feed.isFallback)
        return feed;
      const wider = await read(args.radiusMeters);
      requireCurrentCatalogScope(scope);
      return wider;
    },
    fresh,
  );
}

/** Whether Home would open on this account's saved results for its area. Reads the phone only. */
export async function hasSavedHomeFeed(): Promise<boolean> {
  if (getServiceProvider().mode !== "supabase") return false;
  await hydrateDiscoverSnapshot();
  if (useUIStore.getState().isOffline) return false;
  const key = discoverSnapshotKey(getDiscoverReadArgs(useLocationStore.getState()));
  return peekHydratedDiscoverSnapshot(key) !== undefined;
}

export async function warmHomeFeed(): Promise<void> {
  if (getServiceProvider().mode !== "supabase") return;
  void hydrateDiscoverSnapshot();
  const scope = catalogRequestScope();
  const args = getDiscoverReadArgs(useLocationStore.getState());
  const snapshotKey = discoverSnapshotKey(args);
  const generation = discoverSnapshotGeneration();
  // Home owns the user-visible error or retry. Splash never delays navigation for this promise.
  await loadDiscoverFirstPage(scope, args)
    .then((feed) => {
      if (feed && !feed.isFallback && feed.venues.length > 0) {
        saveDiscoverSnapshot(snapshotKey, feed, generation);
        prefetchFeedDishImages(feed);
      }
    })
    .catch(() => undefined);
}
