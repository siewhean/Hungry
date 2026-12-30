import type { ReactNode } from "react";
import { type StyleProp, View, type ViewStyle } from "react-native";

import { useHungryTheme } from "@/theme";
import { AppText } from "./AppText";
import { getBadgeToneStyles, type BadgeTone } from "./badgeTones";

interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  /** A symbol before the label, drawn in the badge's text colour (e.g. a rating star). */
  icon?: (color: string) => ReactNode;
  /** A dashed outline for something nobody has confirmed, so unknown never looks like "no". */
  unconfirmed?: boolean;
  /** Read instead of the label, for a badge whose label is only part of the meaning. */
  accessibilityLabel?: string;
  numberOfLines?: number;
  /** Where the badge sits, e.g. over a photo. Its shape, size and colour come from the tone. */
  style?: StyleProp<ViewStyle>;
  /** Optional style overrides for the inner tinted pill (e.g. matching a sibling Chip height). */
  pillStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The one small label in the app, for facts nobody can tap: a 24pt round pill with a soft tint
 * that says what it means. Anything that can be tapped is a Chip, which is bigger.
 */
export function Badge({
  label,
  tone = "neutral",
  icon,
  unconfirmed = false,
  accessibilityLabel,
  numberOfLines,
  style,
  pillStyle,
  testID,
}: BadgeProps) {
  const { componentSizes, palette, radii, spacing } = useHungryTheme();
  const { bg, text } = getBadgeToneStyles(palette, tone);

  // The outer row lets the badge follow its parent: left in a column, centred beside taller things.
  return (
    <View style={[{ alignItems: "center", flexDirection: "row", maxWidth: "100%" }, style]}>
      <View
        accessible={accessibilityLabel ? true : undefined}
        accessibilityRole={accessibilityLabel ? "text" : undefined}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        style={[
          {
            alignItems: "center",
            backgroundColor: bg,
            borderRadius: radii.pill,
            flexDirection: "row",
            flexShrink: 1,
            gap: spacing[1],
            justifyContent: "center",
            minHeight: componentSizes.label,
            paddingHorizontal: spacing[2],
            paddingVertical: spacing[0.5],
          },
          unconfirmed ? { borderColor: text, borderStyle: "dashed", borderWidth: 1 } : null,
          pillStyle,
        ]}
      >
        {icon?.(text)}
        <AppText
          variant="micro"
          numberOfLines={numberOfLines}
          style={{ color: text, flexShrink: 1, fontWeight: "700" }}
        >
          {label}
        </AppText>
      </View>
    </View>
  );
}
