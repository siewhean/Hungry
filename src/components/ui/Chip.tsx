import { type ReactNode } from "react";
import { Pressable, type StyleProp, View, type ViewStyle } from "react-native";
import { selectHaptic } from "@/lib/haptics";

import { useHungryTheme } from "@/theme";
import { AppSymbol } from "./AppSymbol";
import { AppText } from "./AppText";
import { PressableScale } from "./PressableScale";

/** Room for a chip's own remove button; its hitSlop brings the target to 44pt. */
const REMOVE_WIDTH = 36;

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
  onPressIn?: () => void;
  disabled?: boolean;
  leftIcon?: ReactNode;
  /** After the label, e.g. a chevron on a chip that opens a menu. */
  rightIcon?: ReactNode;
  /** A cross while chosen, on a chip whose next tap takes it off. */
  removable?: boolean;
  /** A cross that is a button of its own, on a chip that also does something (a recent search). */
  onRemove?: { accessibilityLabel: string; onPress: () => void };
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
  onPressIn,
  disabled = false,
  leftIcon,
  rightIcon,
  removable = false,
  onRemove,
  floating = false,
  style,
  testID,
}: ChipProps) {
  const { componentSizes, opacity, palette, radii, shadows, spacing } = useHungryTheme();
  const ink = useChipInk()(selected, tone);
  // Over a map the page colour stands out where the grey, or a see-through tint, would sink in.
  const restingFill = floating
    ? palette.surface
    : tone === "action"
      ? palette.orangeLight
      : palette.pillFill;
  const showCross = removable && selected;

  const pill = (
    <View
      style={{
        alignItems: "center",
        backgroundColor: selected ? palette.text : restingFill,
        borderRadius: radii.pill,
        flexDirection: "row",
        gap: spacing[1],
        justifyContent: "center",
        minHeight: componentSizes.chip,
        opacity: disabled ? opacity.disabled : 1,
        paddingLeft: spacing[3],
        paddingRight: onRemove ? REMOVE_WIDTH : showCross ? spacing[2] : spacing[3],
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
  const button = (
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
      onPressIn={onPressIn}
      testID={testID}
      style={[
        { justifyContent: "center", minHeight: componentSizes.touchTarget },
        onRemove ? null : style,
      ]}
    >
      {pill}
    </PressableScale>
  );
  if (!onRemove) return button;
  return (
    <View style={style}>
      {button}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={onRemove.accessibilityLabel}
        onPress={onRemove.onPress}
        style={{
          alignItems: "center",
          height: componentSizes.touchTarget,
          justifyContent: "center",
          position: "absolute",
          // Centres the cross in REMOVE_WIDTH while the touch area stays full size.
          right: (REMOVE_WIDTH - componentSizes.touchTarget) / 2,
          width: componentSizes.touchTarget,
        }}
      >
        <AppSymbol name="close" color={palette.textMuted} size={14} />
      </Pressable>
    </View>
  );
}
