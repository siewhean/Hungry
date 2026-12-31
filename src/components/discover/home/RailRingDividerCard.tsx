import { memo } from "react";
import { View } from "react-native";

import { AppSymbol, AppText } from "@/components/ui";
import { useHungryTheme } from "@/theme";

export const RAIL_DIVIDER_CARD_WIDTH = 96;

/**
 * Slim inline marker rendered inside an endless horizontal rail when discovery
 * expands to a wider distance ring, transitions to related nearby items, or
 * wraps back to the start of a fixed curated strip.
 */
export const RailRingDividerCard = memo(function RailRingDividerCard({
  label,
  height,
  kind = "ring",
}: {
  label: string;
  height?: number;
  kind?: "ring" | "continuation" | "wrap";
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const iconName = kind === "wrap" ? "retry" : kind === "continuation" ? "tryingNewFood" : "nearMe";

  return (
    <View
      testID={`rail-divider-${kind}`}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={{
        width: RAIL_DIVIDER_CARD_WIDTH,
        minHeight: height ?? 92,
        borderRadius: radii.xl,
        borderWidth: 1,
        borderColor: palette.border,
        backgroundColor: palette.bgSoft,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: spacing[2],
        paddingVertical: spacing[3],
        gap: spacing[1.5],
      }}
    >
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: radii.pill,
          backgroundColor: palette.surface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <AppSymbol name={iconName} size={14} color={palette.orangeText} />
      </View>
      <AppText
        variant="micro"
        tone="secondary"
        style={{ textAlign: "center", fontWeight: "700" }}
        numberOfLines={3}
      >
        {label}
      </AppText>
    </View>
  );
});
