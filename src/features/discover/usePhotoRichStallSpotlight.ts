import { useEffect, useMemo, useRef, useState } from "react";

import { discoverSnapshotGeneration } from "@/features/discover/discoverSnapshotCache";
import {
  selectTopPhotoRichStalls,
  STALL_SPOTLIGHT_COUNT,
  type StallSpotlightItem,
} from "@/features/discover/stallSpotlight";
import type { DiscoverRepositoryLookup } from "@/features/discover/useDiscoverFeed";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Coordinate, DietaryFlag, DishDetail, VenueSummary } from "@/types/domain";

const CANDIDATE_VENUE_BATCH_LIMIT = 60;

export function usePhotoRichStallSpotlight({
  venues,
  dietaryPreferences,
  repositoryLookup,
  isSupabaseDataSource,
  feedKey,
  enabled,
  omitDistance = false,
  limit = STALL_SPOTLIGHT_COUNT,
  userOrigin,
  buildingCoordinatesById,
}: {
  venues: readonly VenueSummary[];
  dietaryPreferences: readonly DietaryFlag[];
  repositoryLookup: Pick<DiscoverRepositoryLookup, "listDishesByVenue">;
  isSupabaseDataSource: boolean;
  feedKey: string;
  enabled: boolean;
  omitDistance?: boolean;
  limit?: number;
  userOrigin?: Coordinate;
  buildingCoordinatesById?: ReadonlyMap<string, Coordinate>;
}): StallSpotlightItem[] {
  // Moves on when the catalogue changes or the account signs out.
  const generation = discoverSnapshotGeneration();
  // Menus are kept while the feed and the catalogue stay the same. A new object, compared during
  // render before effects run, drops them at once: returning to an earlier feed after a failed
  // request must not revive its old menu, even with identical venue IDs.
  const scope = useMemo(() => ({ feedKey, generation }), [feedKey, generation]);
  const [remote, setRemote] = useState<{
    scope: typeof scope;
    byVenueId: Record<string, DishDetail[]>;
  }>();
  const requested = useRef({ scope, ids: new Set<string>() });

  const candidateVenueIds = useMemo(() => {
    const prioritized = [...venues].sort((a, b) => {
      const aHasTop = Number(Boolean(a.topDishId));
      const bHasTop = Number(Boolean(b.topDishId));
      if (bHasTop !== aHasTop) return bHasTop - aHasTop;
      return (
        (a.distanceMeters ?? Number.POSITIVE_INFINITY) -
        (b.distanceMeters ?? Number.POSITIVE_INFINITY)
      );
    });
    return Array.from(new Set(prioritized.map((v) => v.id))).slice(0, CANDIDATE_VENUE_BATCH_LIMIT);
  }, [venues]);

  const candidateSignature =
    enabled && isSupabaseDataSource && candidateVenueIds.length
      ? JSON.stringify(candidateVenueIds)
      : null;
  const remoteByVenueId = remote?.scope === scope ? remote.byVenueId : undefined;

  useEffect(() => {
    if (!candidateSignature) return;
    const listDishesForVenues = getHungryService().discovery.listDishesForVenues;
    if (!listDishesForVenues) return;

    // The stall list grows as Home's pages land: ask only for the stalls not asked for yet, and
    // let a read already under way finish.
    if (requested.current.scope !== scope) requested.current = { scope, ids: new Set() };
    const asked = requested.current.ids;
    const ids = (JSON.parse(candidateSignature) as string[]).filter((id) => !asked.has(id));
    if (ids.length === 0) return;
    for (const id of ids) asked.add(id);
    // Asked again when the list next changes, never in a loop.
    const forget = () => ids.forEach((id) => asked.delete(id));

    void listDishesForVenues(ids)
      .then((grouped) => {
        if (requested.current.scope !== scope) return;
        // The service answers a failed read with nothing at all.
        if (!grouped || Object.keys(grouped).length === 0) return forget();
        setRemote((current) => ({
          scope,
          byVenueId: { ...(current?.scope === scope ? current.byVenueId : {}), ...grouped },
        }));
      })
      .catch(forget); // Spotlight degrades gracefully to already-loaded dishes on error.
  }, [candidateSignature, scope]);

  const mergedDishesByVenueId = useMemo(() => {
    const map = new Map<string, DishDetail[]>();
    for (const venue of venues) {
      const localDishes = repositoryLookup.listDishesByVenue(venue.id);
      const remoteDishes = remoteByVenueId?.[venue.id] ?? [];
      if (localDishes.length === 0 && remoteDishes.length === 0) continue;
      const byDishId = new Map<string, DishDetail>();
      for (const dish of localDishes) byDishId.set(dish.id, dish);
      for (const dish of remoteDishes) byDishId.set(dish.id, dish);
      map.set(venue.id, Array.from(byDishId.values()));
    }
    return map;
  }, [remoteByVenueId, repositoryLookup, venues]);

  return useMemo(() => {
    if (!enabled) return [];
    return selectTopPhotoRichStalls({
      venues,
      dishesByVenueId: mergedDishesByVenueId,
      dietaryPreferences,
      limit,
      omitDistance,
      userOrigin,
      buildingCoordinatesById,
    });
  }, [
    buildingCoordinatesById,
    dietaryPreferences,
    enabled,
    limit,
    mergedDishesByVenueId,
    omitDistance,
    userOrigin,
    venues,
  ]);
}
