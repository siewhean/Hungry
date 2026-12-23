import { View } from "react-native";

import { AppText, Skeleton, SkeletonText } from "@/components/ui";
import { useDiscoverCardChrome } from "@/components/discover/home/homeCardChrome";
import {
  FOOD_STYLE_ITEM_WIDTH,
  STALL_ROW_CHEVRON_SIZE,
  STALL_ROW_THUMBNAIL_SIZE,
  getFoodStyleButtonMetrics,
} from "@/components/discover/home/homeLayout";
import { SearchResultRowSkeleton } from "@/components/search/SearchResultRow";
import { useHungryTheme } from "@/theme";

// Every skeleton below is built from the same sizes, frames and text line heights as the card it
// stands in for (homeLayout, homeCardChrome, the showcase metrics, AppText's line heights), so the
// page keeps its shape when the real content arrives.

/** The popular-food buttons: a round bowl with a two-line label under it. */
export function PopularFoodStyleSkeleton() {
  const theme = useHungryTheme();
  const { palette, radii, shadows, spacing } = theme;
  const { bowlSize, buttonHeight, labelGap, labelLineHeight } = getFoodStyleButtonMetrics(theme);

  return (
    <>
      {[0, 1, 2, 3].map((slot) => (
        <View
          key={`popular-food-loading-${slot}`}
          style={{ alignItems: "center", height: buttonHeight, width: FOOD_STYLE_ITEM_WIDTH }}
        >
          {/* The bowl keeps its ring and shadow; the picture fills it, as the real one does. */}
          <View
            style={[
              shadows.card,
              {
                backgroundColor: palette.surfaceRaised,
                borderColor: palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                height: bowlSize,
                overflow: "hidden",
                width: bowlSize,
              },
            ]}
          >
            <Skeleton width="100%" height="100%" borderRadius={radii.pill} />
          </View>
          {/* The label reserves two lines of text, whatever the name needs. */}
          <View
            style={{ alignItems: "center", marginTop: labelGap, minHeight: labelLineHeight * 2 }}
          >
            {[70, 54].map((lineWidth) => (
              <View key={lineWidth} style={{ height: labelLineHeight, justifyContent: "center" }}>
                <Skeleton width={lineWidth} height={spacing[3]} borderRadius={radii.sm} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

/** A rail of dish cards: photo, dish name, stall, then price and rating. */
export function DiscoverFoodRailLoadingSkeleton({
  cardWidth,
  imageHeight,
  withReason = false,
}: {
  cardWidth: number;
  /** 0 draws the text-only card. */
  imageHeight: number;
  /** The palate rail adds a "why this suits you" line under the stall name. */
  withReason?: boolean;
}) {
  const chrome = useDiscoverCardChrome();
  const compact = imageHeight === 0;

  return (
    <>
      {[0, 1, 2].map((slot) => (
        <View key={`discover-food-rail-loading-${slot}`} style={chrome.biteCardShell(cardWidth)}>
          {compact ? null : <Skeleton width="100%" height={imageHeight} borderRadius={0} />}
          <View style={chrome.biteCardBody}>
            {compact ? (
              <>
                <SkeletonText variant="bodyBold" width="82%" />
                <SkeletonText variant="bodyBold" width="46%" />
                <SkeletonText variant="bodySmall" width="58%" />
              </>
            ) : (
              <>
                <SkeletonText variant="bodySmallBold" width="82%" />
                <SkeletonText variant="micro" width="58%" />
              </>
            )}
            {withReason ? (
              <>
                <SkeletonText variant="micro" width="90%" />
                <SkeletonText variant="micro" width="50%" />
              </>
            ) : null}
            <View style={chrome.biteCardPriceRow}>
              <SkeletonText variant="bodySmallBold" width={54} />
              <SkeletonText variant="micro" width={44} />
            </View>
          </View>
        </View>
      ))}
    </>
  );
}

/**
 * The "Stalls near you" rows: round logo, stall name, hours, building and menu line, chevron. Most
 * stalls have no dishes yet, so the rows are drawn with the full four lines.
 */
export function DiscoverStallListLoadingSkeleton({ rowCount = 3 }: { rowCount?: number }) {
  const { radii } = useHungryTheme();
  const chrome = useDiscoverCardChrome();

  return (
    <>
      {Array.from({ length: rowCount }, (_, slot) => (
        <View key={`discover-stall-list-loading-${slot}`} style={chrome.stallRowShell}>
          <Skeleton
            width={STALL_ROW_THUMBNAIL_SIZE}
            height={STALL_ROW_THUMBNAIL_SIZE}
            borderRadius={radii.pill}
          />
          <View style={chrome.stallRowText}>
            <SkeletonText variant="bodySmall" width="72%" />
            <SkeletonText variant="micro" width="48%" />
            <SkeletonText variant="micro" width="60%" />
            <SkeletonText variant="micro" width="38%" />
          </View>
          <Skeleton
            width={STALL_ROW_CHEVRON_SIZE}
            height={STALL_ROW_CHEVRON_SIZE}
            borderRadius={radii.sm}
          />
        </View>
      ))}
    </>
  );
}

/** "More near you": the stall rows, under their real title. */
export function VerticalStallShowcaseLoadingSkeleton({ areaPhrase }: { areaPhrase: string }) {
  const { spacing } = useHungryTheme();
  return (
    <View style={{ gap: spacing[3] }}>
      <AppText variant="h2" accessibilityRole="header">
        More {areaPhrase}
      </AppText>
      <View style={{ gap: spacing[2] }}>
        {[0, 1, 2].map((row) => (
          <SearchResultRowSkeleton key={row} />
        ))}
      </View>
    </View>
  );
}
