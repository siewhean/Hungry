import { View } from "react-native";

import { AppSymbol, AppText, PressableScale } from "@/components/ui";
import { selectHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

interface SearchFilterPillProps {
  label: string;
  accessibilityLabel?: string;
  /** A chosen filter: filled in the text colour with a cross, since tapping it takes it off. */
  selected?: boolean;
  /** "action" does something once (turn on location) and is tinted, so it never reads as a filter. */
  tone?: "filter" | "action";
  onPress: () => void;
  testID?: string;
}

const PILL_HEIGHT = 34;

/**
 * One filter above the search results. The pill is 34pt tall so the row stays quieter than the
 * search field and the dishes below it; the area around it keeps the full touch target.
 */
export function SearchFilterPill({
  label,
  accessibilityLabel,
  selected = false,
  tone = "filter",
  onPress,
  testID,
}: SearchFilterPillProps) {
  const { colorScheme, componentSizes, palette, radii, spacing } = useHungryTheme();
  const isAction = tone === "action";
  const fill = selected
    ? palette.text
    : isAction
      ? palette.orangeLight
      : colorScheme === "dark"
        ? palette.surface
        : palette.bgSoft;
  const ink = selected ? palette.bg : isAction ? palette.orangeText : palette.text;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={() => {
        selectHaptic();
        onPress();
      }}
      testID={testID}
      style={{ justifyContent: "center", minHeight: componentSizes.touchTarget }}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: fill,
          borderRadius: radii.pill,
          flexDirection: "row",
          gap: spacing[1],
          minHeight: PILL_HEIGHT,
          paddingLeft: spacing[3],
          paddingRight: selected ? spacing[2] : spacing[3],
        }}
      >
        {isAction ? <AppSymbol name="location" color={ink} size={14} /> : null}
        <AppText
          variant="bodySmallBold"
          numberOfLines={1}
          style={{ color: ink, flexShrink: 1, fontWeight: selected || isAction ? "700" : "600" }}
        >
          {label}
        </AppText>
        {selected ? <AppSymbol name="close" color={ink} size={14} /> : null}
      </View>
    </PressableScale>
  );
}
