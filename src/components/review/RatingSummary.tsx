import { View } from "react-native";
import { Star } from "lucide-react-native";

import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { useHungryTheme } from "@/theme";

const STAR_COUNT = 5;
/** The star glyph sits a little inside its box; the fill edge follows the glyph, not the box. */
const GLYPH_INSET = 0.08;

/** How much of star `index` (0 to 4) is lit for a rating: 4.4 lights four stars and 40% of the fifth. */
export function starFill(rating: number, index: number): number {
  const clamped = Math.min(STAR_COUNT, Math.max(0, Number.isFinite(rating) ? rating : 0));
  return Math.min(1, Math.max(0, clamped - index));
}

/** Width of the lit part of a star, as a share of its box. */
export function litShare(fill: number): number {
  if (fill <= 0) return 0;
  if (fill >= 1) return 1;
  return GLYPH_INSET + (1 - 2 * GLYPH_INSET) * fill;
}

type Props = {
  rating: number;
  count: number;
  /** What one rating is called on this page: "rating" (default) or "dish rating". */
  noun?: string;
  /** "md" for a page header, "sm" for a dense row. */
  size?: "md" | "sm";
  testID?: string;
};

/**
 * The average rating on a dish or stall page: five stars lit to the exact score (4.4 shows four
 * stars and part of the fifth, so 4.4 and 3.6 never look alike), the score, and the count. The
 * number carries the meaning; the stars are the picture. One accessible element.
 */
export function RatingSummary({ rating, count, noun = "rating", size = "md", testID }: Props) {
  const { palette, spacing } = useHungryTheme();
  if (count <= 0) {
    return (
      <AppText variant="bodySmall" tone="secondary" testID={testID}>
        No ratings yet
      </AppText>
    );
  }
  const starSize = size === "md" ? 16 : 13;
  const plural = count === 1 ? noun : `${noun}s`;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Rated ${rating.toFixed(1)} out of 5 from ${count} ${plural}`}
      testID={testID}
      style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}
    >
      <View style={{ flexDirection: "row", gap: 2 }}>
        {Array.from({ length: STAR_COUNT }, (_, index) => {
          const share = litShare(starFill(rating, index));
          return (
            <View key={index} style={{ height: starSize, width: starSize }}>
              <AppSymbol
                name="star.fill"
                fallback={Star}
                filled
                size={starSize}
                color={palette.border}
              />
              {share > 0 ? (
                <View
                  testID={testID ? `${testID}-star-${index}` : undefined}
                  style={{
                    height: starSize,
                    left: 0,
                    overflow: "hidden",
                    position: "absolute",
                    top: 0,
                    width: starSize * share,
                  }}
                >
                  <AppSymbol
                    name="star.fill"
                    fallback={Star}
                    filled
                    size={starSize}
                    color={palette.starStroke}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <AppText variant={size === "md" ? "bodySmallBold" : "micro"} style={{ fontWeight: "800" }}>
        {rating.toFixed(1)}
      </AppText>
      <AppText variant={size === "md" ? "bodySmall" : "micro"} tone="secondary">
        ({count} {plural})
      </AppText>
    </View>
  );
}
