import { type ReactNode } from "react";
import { type StyleProp, View, type ViewStyle } from "react-native";
import { selectHaptic } from "@/lib/haptics";

import { useHungryTheme } from "@/theme";
import { AppSymbol } from "./AppSymbol";
import { AppText } from "./AppText";
import { PressableScale } from "./PressableScale";

type ChipRole = "button" | "tab" | "checkbox" | "radio";

export interface ChipProps {
  label: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** "tab" inside a tablist, "checkbox" or "radio" in a form; buttons otherwise. */
  accessibilityRole?: ChipRole;
  selected?: boolean;
  /** "action" does something once (turn on location, add a tag) and is tinted, never filled. */
  tone?: "filter" | "action";
  onPress?: () => void;
  disabled?: boolean;
  leftIcon?: ReactNode;
  /** After the label, e.g. a chevron on a chip that opens a menu. */
  rightIcon?: ReactNode;
  /** A cross while chosen, on a chip whose next tap takes it off. */
  removable?: boolean;
  /** Lifts the chip off a map or a photo. */
  floating?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The colour of a chip's label, for the icons beside it. */
export function useChipInk(): (selected: boolean, tone?: ChipProps["tone"]) => string {
  const { palette } = useHungryTheme();
  return (selected, tone = "filter") =>
    selected ? palette.bg : tone === "action" ? palette.orangeText : palette.text;
}

/**
 * The one chip in the app: a 34pt round pill, quiet grey until chosen, then filled in the text
 * colour. The area around it keeps the full touch target, so rows of chips need no extra gap
 * between lines. Labels nobody can tap are a Badge, which is smaller.
 */
export function Chip({
  label,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = "button",
  selected = false,
  tone = "filter",
  onPress,
  disabled = false,
  leftIcon,
  rightIcon,
  removable = false,
  floating = false,
  style,
  testID,
}: ChipProps) {
  const { colorScheme, componentSizes, opacity, palette, radii, shadows, spacing } =
    useHungryTheme();
  const ink = useChipInk()(selected, tone);
  const fill = selected
    ? palette.text
    : tone === "action"
      ? palette.orangeLight
      : colorScheme === "dark"
        ? palette.surface
        : palette.bgSoft;
  const showCross = removable && selected;

  const pill = (
    <View
      style={{
        alignItems: "center",
        backgroundColor: fill,
        borderRadius: radii.pill,
        flexDirection: "row",
        gap: spacing[1],
        justifyContent: "center",
        minHeight: componentSizes.chip,
        opacity: disabled ? opacity.disabled : 1,
        paddingLeft: spacing[3],
        paddingRight: showCross ? spacing[2] : spacing[3],
        ...(floating ? shadows.floating : null),
      }}
    >
      {leftIcon}
      <AppText
        variant="bodySmallBold"
        numberOfLines={1}
        style={{
          color: ink,
          flexShrink: 1,
          fontWeight: selected || tone === "action" ? "700" : "600",
        }}
      >
        {label}
      </AppText>
      {showCross ? <AppSymbol name="close" color={ink} size={14} /> : rightIcon}
    </View>
  );

  // A chip with nothing to press is plain text: no button role, no haptic.
  if (!onPress) {
    return (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={accessibilityLabel ?? label}
        style={style}
        testID={testID}
      >
        {pill}
      </View>
    );
  }

  const isChecked = accessibilityRole === "checkbox" || accessibilityRole === "radio";
  return (
    <PressableScale
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={isChecked ? { checked: selected, disabled } : { selected, disabled }}
      aria-selected={accessibilityRole === "tab" ? selected : undefined}
      aria-checked={isChecked ? selected : undefined}
      disabled={disabled}
      onPress={() => {
        selectHaptic();
        onPress();
      }}
      testID={testID}
      style={[{ justifyContent: "center", minHeight: componentSizes.touchTarget }, style]}
    >
      {pill}
    </PressableScale>
  );
}
