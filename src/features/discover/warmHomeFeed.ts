import { DISCOVER_FIRST_PAGE_LIMIT } from "@/features/discover/bites";
import { getDiscoverReadArgs } from "@/features/discover/discoverReadArgs";
import {
  hydrateDiscoverSnapshot,
  prefetchFeedDishImages,
  saveDiscoverSnapshot,
} from "@/features/discover/discoverSnapshotCache";
import { readDiscoverFirstPage } from "@/features/discover/feedCache";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import { catalogRequestScope, requireCurrentCatalogScope } from "@/lib/services/catalogReads";
import { useLocationStore } from "@/store/useLocationStore";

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
      const feed = await discovery.listDiscoveryFeedByLocation({
        areaName: args.areaName,
        lat: args.geoCellLatitude,
        lng: args.geoCellLongitude,
        radiusMeters: args.radiusMeters,
        limit: DISCOVER_FIRST_PAGE_LIMIT,
        deferEnrichment: true,
      });
      requireCurrentCatalogScope(scope);
      return feed;
    },
    fresh,
  );
}

export async function warmHomeFeed(): Promise<void> {
  if (getServiceProvider().mode !== "supabase") return;
  void hydrateDiscoverSnapshot();
  const scope = catalogRequestScope();
  const args = getDiscoverReadArgs(useLocationStore.getState());
  const key = discoverFirstPageKey(scope, args);
  // Home owns the user-visible error or retry. Splash never delays navigation for this promise.
  await loadDiscoverFirstPage(scope, args)
    .then((feed) => {
      if (feed && !feed.isFallback && feed.venues.length > 0) {
        saveDiscoverSnapshot(key, feed);
        prefetchFeedDishImages(feed);
      }
    })
    .catch(() => undefined);
}
