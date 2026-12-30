import { View } from "react-native";

import { AppText, Badge } from "@/components/ui";
import {
  MIN_REVIEWS_FOR_SUMMARY,
  ratingsHeadline,
  type ReviewSummary,
} from "@/features/detail/dishReviewSummary";
import { dishRatingSummary } from "@/features/review/dishRatingSummary";
import { useHungryTheme } from "@/theme";
import { RatingStar } from "@/components/ui/RatingStar";

type Props = {
  /** The dish's rating and how many star ratings it has (all of them, written or not). */
  rating: number;
  ratingCount: number;
  summary: ReviewSummary;
  /** More written reviews exist than are loaded. */
  hasMore: boolean;
  /** The histogram and "People mention" words; off leaves only the count line (the A/B control). */
  showBreakdown?: boolean;
};

/**
 * Above the reviews: the score, "118 ratings · 1 written review", a star histogram and the
 * words several diners used. The full list has DishRatingBars instead.
 * The histogram and words describe the written reviews that are loaded, and say so.
 */
export function DishReviewSummary({
  rating,
  ratingCount,
  summary,
  hasMore,
  showBreakdown = true,
}: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const ratingSummary = dishRatingSummary(rating, ratingCount);
  const headline =
    ratingSummary.average === undefined && ratingSummary.label
      ? [
          ratingSummary.label,
          summary.total > 0
            ? `${summary.total} written ${summary.total === 1 ? "review" : "reviews"}`
            : undefined,
        ]
          .filter(Boolean)
          .join(" · ")
      : ratingsHeadline(ratingCount, summary.total, hasMore);
  const showHistogram = showBreakdown && summary.total >= MIN_REVIEWS_FOR_SUMMARY;
  const maxCount = Math.max(1, ...summary.counts);

  return (
    <View style={{ gap: spacing[3] }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
        {ratingSummary.average !== undefined ? (
          <>
            <RatingStar size={18} />
            <AppText variant="h3">{ratingSummary.average.toFixed(1)}</AppText>
          </>
        ) : null}
        <AppText variant="bodySmall" tone="secondary" accessibilityRole="text">
          {headline}
        </AppText>
      </View>

      {showHistogram ? (
        <View
          testID="dish-review-histogram"
          accessible
          accessibilityLabel={[5, 4, 3, 2, 1]
            .map((star) => `${summary.counts[star - 1]} at ${star} stars`)
            .join(", ")}
          style={{ gap: spacing[1] }}
        >
          {[5, 4, 3, 2, 1].map((star) => (
            <View
              key={star}
              style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}
            >
              <AppText variant="micro" tone="secondary" style={{ width: 12 }}>
                {star}
              </AppText>
              <View
                style={{
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.pill,
                  flex: 1,
                  height: 8,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    backgroundColor: palette.starFill,
                    borderRadius: radii.pill,
                    height: 8,
                    width: `${(summary.counts[star - 1] / maxCount) * 100}%`,
                  }}
                />
              </View>
              <AppText variant="micro" tone="secondary" style={{ textAlign: "right", width: 24 }}>
                {summary.counts[star - 1]}
              </AppText>
            </View>
          ))}
          <AppText variant="micro" tone="muted">
            {hasMore ? "Stars in the written reviews loaded so far" : "Stars in written reviews"}
          </AppText>
        </View>
      ) : null}

      {showBreakdown ? <PeopleMention mentioned={summary.mentioned} /> : null}
    </View>
  );
}

/** The words several diners used about a dish. Nothing when no word came up twice. */
export function PeopleMention({ mentioned }: { mentioned: ReviewSummary["mentioned"] }) {
  const { spacing } = useHungryTheme();
  if (mentioned.length === 0) return null;
  return (
    <View style={{ gap: spacing[1] }}>
      <AppText variant="bodySmallBold">People mention</AppText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
        {mentioned.map((entry) => (
          <Badge key={entry.tag} label={`${entry.tag} · ${entry.count}`} />
        ))}
      </View>
    </View>
  );
}
