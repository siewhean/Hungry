import { Pressable, View } from "react-native";

import { ReviewStars } from "@/components/review/ReviewStars";
import { AppText } from "@/components/ui";
import { RatingStar } from "@/components/ui/RatingStar";
import type { DishRatingBars as RatingBars } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";

/** A few ratings out of many still show as a dot, so they are not mistaken for none. */
const MIN_BAR_PERCENT = 2;
const STARS = [5, 4, 3, 2, 1] as const;

type Props = {
  /** The dish's score; undefined while it has too few ratings to give one. */
  average?: number;
  ratingCount: number;
  /** Ratings of each star, index 0 = 1 star. Undefined leaves the bars out. */
  bars?: RatingBars;
  /** The star whose reviews are shown now. */
  selectedStar: number | null;
  onSelectStar: (star: number | null) => void;
};

/**
 * The score of a dish beside a bar for each star, 5 down to 1. A tap on a bar reads only the
 * reviews with that many stars; a second tap reads them all again.
 */
export function DishRatingBars({ average, ratingCount, bars, selectedStar, onSelectStar }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const total = bars?.reduce((sum, count) => sum + count, 0) ?? 0;
  const ratings = `${ratingCount} ${ratingCount === 1 ? "rating" : "ratings"}`;
  return (
    <View
      testID="dish-rating-bars"
      style={{ alignItems: "center", flexDirection: "row", gap: spacing[5] }}
    >
      {average === undefined ? null : (
        <View
          accessible
          accessibilityLabel={`Rated ${average.toFixed(1)} out of 5 from ${ratings}`}
          style={{ gap: spacing[1] }}
        >
          <AppText variant="displaySm" style={{ fontVariant: ["tabular-nums"] }}>
            {average.toFixed(1)}
          </AppText>
          <ReviewStars rating={Math.round(average)} size={16} />
          <AppText variant="bodySmall" tone="secondary">
            {ratings}
          </AppText>
        </View>
      )}
      {bars && total > 0 ? (
        <View style={{ flex: 1 }}>
          {STARS.map((star) => {
            const count = bars[star - 1];
            const selected = selectedStar === star;
            const dimmed = selectedStar !== null && !selected;
            return (
              <Pressable
                key={star}
                accessibilityRole="button"
                accessibilityLabel={`${star} ${star === 1 ? "star" : "stars"}, ${count} ${count === 1 ? "rating" : "ratings"}`}
                accessibilityHint={selected ? "Shows every review" : "Shows only these reviews"}
                accessibilityState={{ disabled: count === 0, selected }}
                disabled={count === 0}
                onPress={() => onSelectStar(selected ? null : star)}
                style={({ pressed }) => ({
                  alignItems: "center",
                  flexDirection: "row",
                  gap: spacing[1.5],
                  // Five rows sit beside the score, so each reaches past its bar instead of 44pt.
                  minHeight: 26,
                  opacity: pressed ? 0.6 : dimmed ? 0.45 : 1,
                })}
              >
                <AppText
                  variant={selected ? "bodySmallBold" : "bodySmall"}
                  style={{ fontVariant: ["tabular-nums"], textAlign: "right", width: 10 }}
                >
                  {star}
                </AppText>
                <RatingStar size={13} />
                <View
                  style={{
                    backgroundColor: palette.pillFill,
                    borderRadius: radii.pill,
                    flex: 1,
                    height: 8,
                    overflow: "hidden",
                  }}
                >
                  {count > 0 ? (
                    <View
                      style={{
                        backgroundColor: palette.starFill,
                        borderRadius: radii.pill,
                        height: 8,
                        width: `${Math.max(MIN_BAR_PERCENT, (count / total) * 100)}%`,
                      }}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
