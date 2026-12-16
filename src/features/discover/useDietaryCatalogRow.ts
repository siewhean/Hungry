import { useCallback, useEffect, useMemo } from "react";

import {
  dedupeStallDishes,
  isTreatBite,
  dietaryRowSeeAllFilter,
  dietaryRowTitle,
  placeDishesFirst,
  planDietaryCatalogRow,
} from "@/features/discover/dietaryCatalogRow";
import { dishMeetsDietaryNeeds, type HomeChipId } from "@/features/discover/homeChipFilter";
import { HOME_CHEAP_PRICE_LIMIT } from "@/features/discover/homeFilters";
import { useEndlessDishRail } from "@/features/discover/useEndlessDishRail";
import type { CatalogRawDishCard } from "@/lib/services/catalog";

type UseDietaryCatalogRowOptions = {
  /** Live builds with an area to read around; off in the mock build and before an area is set. */
  enabled: boolean;
  chipIds: readonly HomeChipId[];
  savedNeeds: readonly string[];
  latitude: number;
  longitude: number;
  radiusMeters: number;
  /** The mall or food centre the diner is in: its dishes lead the row. */
  placeId?: string;
};

/**
 * Home shows one featured dish per stall, so the Vegetarian chip (or saved halal, vegetarian or
 * vegan needs) alone found almost nothing. This row reads those dishes near the diner from the
 * catalogue, nearest first, and keeps only the ones that meet every need.
 */
export function useDietaryCatalogRow({
  enabled,
  chipIds,
  savedNeeds,
  latitude,
  longitude,
  radiusMeters,
  placeId,
}: UseDietaryCatalogRowOptions) {
  const chipKey = chipIds.join("|");
  const needsKey = savedNeeds.join("|");
  const plan = useMemo(
    () => (enabled ? planDietaryCatalogRow(chipIds, savedNeeds) : null),
    // The keys stand for the arrays, so a new array with the same chips keeps the same plan.
    [chipKey, enabled, needsKey],
  );
  const request = useMemo(
    () =>
      plan
        ? {
            coordinate: { latitude, longitude },
            radiusMeters,
            sort: "nearby" as const,
            dietaryFlags: plan.serverFlags,
            ...(plan.cheap ? { maxPrice: HOME_CHEAP_PRICE_LIMIT - 0.01 } : {}),
          }
        : null,
    [latitude, longitude, plan, radiusMeters],
  );
  const clientNeeds = plan?.clientNeeds;
  const keep = useCallback(
    (card: CatalogRawDishCard) => dishMeetsDietaryNeeds(card, clientNeeds ?? []),
    [clientNeeds],
  );
  const rail = useEndlessDishRail(request, {
    keep: clientNeeds?.length ? keep : undefined,
    keepKey: clientNeeds?.join(","),
  });
  const { loadFirstPage } = rail;
  // The first page once per request; toggling a chip off and on never reads a second page.
  useEffect(() => {
    if (request) loadFirstPage();
  }, [loadFirstPage, request]);

  const cards = useMemo(
    // Proper dishes, not cakes or drinks: a dietary need asks what the diner can eat for a meal.
    () =>
      placeDishesFirst(dedupeStallDishes(rail.bites.filter((bite) => !isTreatBite(bite))), placeId),
    [placeId, rail.bites],
  );
  const heading = useMemo(() => (plan ? dietaryRowTitle(plan) : null), [plan]);
  const seeAllFilter = useMemo(() => (plan ? dietaryRowSeeAllFilter(plan) : null), [plan]);

  return {
    /** The row reads at all. */
    isActive: plan !== null,
    cards,
    title: heading?.title ?? "",
    subtitle: heading?.subtitle,
    /** The dish list filter See all carries, or null when it cannot show the same dishes. */
    seeAllFilter,
    /** The first page is on its way: the row shows its skeleton, and Home is not "empty". */
    isLoadingFirst: plan !== null && !rail.hasLoaded,
    hasFailed: rail.hasFailed,
    retry: rail.retry,
    loadMore: rail.loadMore,
    isLoadingMore: rail.isLoadingMore,
  };
}
