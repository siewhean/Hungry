import { memo, useEffect, useMemo } from "react";
import { View } from "react-native";

import { DiscoverBiteRail } from "@/components/discover/home/DiscoverBiteRail";
import type { DiscoverRailLayout } from "@/components/discover/home/homeLayout";
import type { CuratedCuisineRailDef } from "@/features/discover/homeFeedInterleaver";
import { RAIL_PAGE_SIZE } from "@/features/discover/railPaging";
import { useEndlessDishRail, type EndlessRailItem } from "@/features/discover/useEndlessDishRail";
import type { CatalogCoordinate } from "@/lib/services/catalog";
import type { Bite } from "@/lib/services/types";

export function buildDividersByNextKey<T>(
  entries: readonly EndlessRailItem<T>[],
): Map<string, { label: string; dividerKind: "ring" | "continuation" }> {
  const map = new Map<string, { label: string; dividerKind: "ring" | "continuation" }>();
  let pending: { label: string; dividerKind: "ring" | "continuation" } | undefined;
  for (const entry of entries) {
    if (entry.kind === "divider") {
      pending = { label: entry.label, dividerKind: entry.dividerKind };
    } else if (pending) {
      map.set(entry.key, pending);
      pending = undefined;
    }
  }
  return map;
}

/**
 * Self-contained Act 3 endless cuisine rail. Mounted lazily only once the diner scrolls
 * past Cycle 5 of the Home feed so initial Home load fires zero extra requests.
 */
export const CuratedCuisineEndlessRail = memo(function CuratedCuisineEndlessRail({
  def,
  coordinate,
  radiusMeters,
  dietaryFlags,
  resetKey,
  canSeeAll,
  gapBelow = 0,
  isVisible,
  layout,
  getCardLabel,
  onBiteOptions,
  onOpenBite,
  onPrefetchBite,
  onPrefetchCollection,
  onSeeAll,
}: {
  def: CuratedCuisineRailDef;
  coordinate: CatalogCoordinate | null;
  radiusMeters: number;
  dietaryFlags?: readonly string[];
  resetKey: string;
  canSeeAll: boolean;
  /** Space under the row. The row owns it, so a row with nothing to show leaves no gap. */
  gapBelow?: number;
  isVisible: boolean;
  layout: DiscoverRailLayout;
  getCardLabel: (bite: Bite) => string;
  onBiteOptions?: (bite: Bite) => void;
  onOpenBite: (bite: Bite, buttonId: string) => void;
  onPrefetchBite: (bite: Bite) => void;
  onPrefetchCollection: () => void;
  onSeeAll: () => void;
}) {
  const request = useMemo(
    () =>
      coordinate
        ? {
            coordinate,
            radiusMeters,
            ...(dietaryFlags?.length ? { dietaryFlags: [...dietaryFlags] } : {}),
            foodKeywords: [...def.keywords],
            sort: "quality" as const,
          }
        : null,
    [coordinate, def.keywords, dietaryFlags, radiusMeters],
  );
  const rail = useEndlessDishRail(request, { expandRings: true, continuationOnExhaust: true });

  useEffect(() => {
    if (request && rail.bites.length === 0 && !rail.isLoadingMore && rail.hasMore) {
      rail.loadMore();
    }
  }, [rail, request]);

  const dividersByKey = useMemo(() => buildDividersByNextKey(rail.entries), [rail.entries]);

  if (!rail.bites.length && !rail.isLoadingMore) return null;

  return (
    <View style={{ paddingBottom: gapBelow }}>
      <DiscoverBiteRail
        buttonId={`cuisine_${def.id}_bite_card`}
        canSeeAll={canSeeAll}
        cards={rail.bites}
        dividersByKey={dividersByKey}
        getCardLabel={getCardLabel}
        hasMore={rail.hasMore}
        initialCount={RAIL_PAGE_SIZE}
        isLoading={rail.isLoadingMore && rail.bites.length === 0}
        isLoadingMore={rail.isLoadingMore && rail.bites.length > 0}
        isVisible={isVisible}
        layout={layout}
        onBiteOptions={onBiteOptions}
        onOpenBite={onOpenBite}
        onPrefetchBite={onPrefetchBite}
        onPrefetchCollection={onPrefetchCollection}
        onReachEnd={rail.loadMore}
        onSeeAll={onSeeAll}
        rail="quickBites"
        resetKey={`cuisine:${def.id}:${resetKey}`}
        seeAllLabel={`See all ${def.title.toLowerCase()}`}
        title={def.title}
        variant="rating"
      />
    </View>
  );
});
