import { useEffect, useMemo, useState } from "react";

import {
  selectTopPhotoRichStalls,
  STALL_SPOTLIGHT_COUNT,
  type StallSpotlightItem,
} from "@/features/discover/stallSpotlight";
import type { DiscoverRepositoryLookup } from "@/features/discover/useDiscoverFeed";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { DietaryFlag, DishDetail, VenueSummary } from "@/types/domain";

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
}: {
  venues: readonly VenueSummary[];
  dietaryPreferences: readonly DietaryFlag[];
  repositoryLookup: Pick<DiscoverRepositoryLookup, "listDishesByVenue">;
  isSupabaseDataSource: boolean;
  feedKey: string;
  enabled: boolean;
  omitDistance?: boolean;
  limit?: number;
}): StallSpotlightItem[] {
  const [remote, setRemote] = useState<{
    batch: { feedKey: string; ids: string[] };
    byVenueId: Record<string, DishDetail[]>;
  }>();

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

  // Compare by batch identity during render, before effects run. Returning to an earlier
  // feed after a failed request must not revive its old menu, even with identical venue IDs.
  const candidateSignature =
    enabled && isSupabaseDataSource && candidateVenueIds.length
      ? JSON.stringify(candidateVenueIds)
      : null;
  const batch = useMemo(
    () =>
      candidateSignature ? { feedKey, ids: JSON.parse(candidateSignature) as string[] } : null,
    [candidateSignature, feedKey],
  );
  const remoteByVenueId = remote && remote.batch === batch ? remote.byVenueId : undefined;

  useEffect(() => {
    if (!batch) return;
    const listDishesForVenues = getHungryService().discovery.listDishesForVenues;
    if (!listDishesForVenues) return;

    let active = true;
    void listDishesForVenues(batch.ids)
      .then((grouped) => {
        if (active && grouped) setRemote({ batch, byVenueId: grouped });
      })
      .catch(() => {
        // Spotlight degrades gracefully to already-loaded dishes on error.
      });

    return () => {
      active = false;
    };
  }, [batch]);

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
    });
  }, [dietaryPreferences, enabled, limit, mergedDishesByVenueId, omitDistance, venues]);
}
