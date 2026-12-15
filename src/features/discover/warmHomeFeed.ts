import { getNearestSingaporeAreaWithin } from "@/lib/geo/singaporeBuildings";
import { DISCOVER_FIRST_PAGE_LIMIT } from "@/features/discover/bites";
import { getDiscoverReadArgs } from "@/features/discover/discoverReadArgs";
import { readDiscoverFirstPage } from "@/features/discover/feedCache";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import {
  catalogReadOutcome,
  catalogRequestScope,
  requireCurrentCatalogScope,
} from "@/lib/services/catalogReads";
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
      const read = (areaName?: string) =>
        discovery.listDiscoveryFeedByLocation({
          areaName,
          lat: args.geoCellLatitude,
          lng: args.geoCellLongitude,
          radiusMeters: args.radiusMeters,
          limit: DISCOVER_FIRST_PAGE_LIMIT,
          deferEnrichment: true,
        });
      // Share a single recovery attempt. The named-area query avoids the GPS scan.
      const feed = await read(args.areaName).catch(async (error: unknown) => {
        const outcome = catalogReadOutcome(error);
        if (outcome !== "server" && outcome !== "timeout" && outcome !== "network") throw error;
        await new Promise((resolve) => setTimeout(resolve, 350));
        requireCurrentCatalogScope(scope);
        const area =
          args.areaName ??
          getNearestSingaporeAreaWithin(
            args.geoCellLatitude,
            args.geoCellLongitude,
            args.radiusMeters / 1000,
          );
        const recovered = await read(area);
        if (args.areaName || !area || !recovered) return recovered;
        // The server measures from the area centre. Never show that as GPS distance.
        if (!recovered.venues.length) throw error;
        return {
          ...recovered,
          venues: recovered.venues.map((venue) => ({ ...venue, distanceMeters: undefined })),
          results: recovered.results.map((result) => ({
            ...result,
            dish: { ...result.dish, distanceMeters: 0 },
          })),
        };
      });
      requireCurrentCatalogScope(scope);
      return feed;
    },
    fresh,
  );
}

export async function warmHomeFeed(): Promise<void> {
  if (getServiceProvider().mode !== "supabase") return;
  const args = getDiscoverReadArgs(useLocationStore.getState());
  // Home owns the user-visible error or retry. Splash never delays navigation for this promise.
  await loadDiscoverFirstPage(catalogRequestScope(), args).catch(() => undefined);
}
