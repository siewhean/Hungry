import { memo, useCallback, type ComponentProps } from "react";
import { Pressable, View } from "react-native";

import { DiscoverBiteRail } from "@/components/discover/home/DiscoverBiteRail";
import { AppText } from "@/components/ui";
import { RAIL_PAGE_SIZE } from "@/features/discover/railPaging";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";

type SharedRailProps = Pick<
  ComponentProps<typeof DiscoverBiteRail>,
  | "canSeeAll"
  | "getCardLabel"
  | "isVisible"
  | "layout"
  | "onBiteOptions"
  | "onOpenBite"
  | "onPrefetchBite"
  | "onPrefetchCollection"
>;

type DietaryNearbyRailProps = SharedRailProps & {
  title: string;
  subtitle?: string;
  cards: Bite[];
  /** The dish list filter See all opens with; null hides See all (it could not show the same). */
  seeAllFilter: string | null;
  onOpenDishList: (filter: string) => void;
  /** The first page is on its way. */
  isLoadingFirst: boolean;
  /** The Home chips are still being applied (the page-wide skeleton). */
  isPageLoading: boolean;
  hasFailed: boolean;
  onRetry: () => void;
  onReachEnd: () => void;
  isLoadingMore: boolean;
  resetKey: string;
};

/**
 * The row of dietary dishes read from the catalogue, at the top of Home: a skeleton while the
 * first page loads, a small Try again when it fails, and nothing when there are no such dishes.
 */
export const DietaryNearbyRail = memo(function DietaryNearbyRail({
  title,
  subtitle,
  cards,
  seeAllFilter,
  onOpenDishList,
  isLoadingFirst,
  isPageLoading,
  hasFailed,
  onRetry,
  onReachEnd,
  isLoadingMore,
  resetKey,
  canSeeAll,
  ...railProps
}: DietaryNearbyRailProps) {
  const { palette, spacing } = useHungryTheme();
  const handleSeeAll = useCallback(() => {
    if (seeAllFilter) onOpenDishList(seeAllFilter);
  }, [onOpenDishList, seeAllFilter]);

  if (hasFailed && cards.length === 0) {
    return (
      <View style={{ gap: spacing[1] }} testID="dietary-nearby-error">
        <AppText variant="h2" numberOfLines={2} style={{ color: palette.text }}>
          {title}
        </AppText>
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          <AppText variant="bodySmall" tone="secondary" style={{ flexShrink: 1 }}>
            {"Couldn't load these dishes."}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Try loading ${title} again`}
            hitSlop={8}
            onPress={onRetry}
            style={{ justifyContent: "center", minHeight: 44 }}
          >
            <AppText variant="bodySmallBold" tone="accent">
              Try again
            </AppText>
          </Pressable>
        </View>
      </View>
    );
  }
  const isLoading = isPageLoading || (isLoadingFirst && cards.length === 0);
  if (!isLoading && cards.length === 0) return null;
  return (
    <DiscoverBiteRail
      {...railProps}
      canSeeAll={canSeeAll && seeAllFilter !== null}
      isLoading={isLoading}
      rail="quickBites"
      resetKey={resetKey}
      title={title}
      subtitle={subtitle}
      seeAllLabel={`See all: ${title}${subtitle ? `, ${subtitle}` : ""}`}
      cards={cards}
      onSeeAll={handleSeeAll}
      onReachEnd={onReachEnd}
      isLoadingMore={isLoadingMore}
      initialCount={RAIL_PAGE_SIZE}
      variant="rating"
      buttonId="dietary_nearby_bite_card"
    />
  );
});
