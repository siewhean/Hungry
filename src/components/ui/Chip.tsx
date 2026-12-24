import { type ReactNode } from "react";
import { StyleSheet, type StyleProp, View, type ViewStyle } from "react-native";
import { selectHaptic } from "@/lib/haptics";

import { useHungryTheme } from "@/theme";
import { AppText } from "./AppText";
import { PressableScale } from "./PressableScale";

interface ChipProps {
  label: string;
  accessibilityLabel?: string;
  /** "tab" inside a tablist; buttons otherwise. */
  accessibilityRole?: "button" | "tab";
  selected?: boolean;
  /** A solid fill for the chosen chip, for chips that sit over a map or photo. */
  solid?: boolean;
  /** "ink" fills with the text colour, so a chosen chip does not compete with an orange button. */
  solidTone?: "accent" | "ink";
  onPress?: () => void;
  leftIcon?: ReactNode;
  /** After the label, e.g. a chevron on a chip that opens a menu. */
  rightIcon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Chip({
  label,
  accessibilityLabel,
  accessibilityRole = "button",
  selected = false,
  solid = false,
  solidTone = "accent",
  onPress,
  leftIcon,
  rightIcon,
  style,
  testID,
}: ChipProps) {
  const { colorScheme, componentCornerCurve, componentRadii, componentSizes, palette, spacing } =
    useHungryTheme();

  const solidFill = solidTone === "ink" ? palette.text : palette.orangeControl;
  const solidLabel = solidTone === "ink" ? palette.bg : palette.textOnPrimary;
  const chipStyle = {
    backgroundColor:
      selected && solid
        ? solidFill
        : selected
          ? palette.orangeLight
          : colorScheme === "dark"
            ? palette.surfaceRaised
            : palette.surface,
    borderColor: selected ? (solid ? solidFill : palette.orange) : palette.border,
    borderRadius: componentRadii.button,
    borderCurve: componentCornerCurve.borderCurve,
    minHeight: componentSizes.touchTarget,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    justifyContent: "center" as const,
  };

  const content = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[2] }}>
      {leftIcon}
      <AppText
        variant="bodySmallBold"
        style={{
          color:
            selected && solid ? solidLabel : selected ? palette.orangeText : palette.textSecondary,
          flexShrink: 1,
          fontWeight: selected ? "700" : "500",
        }}
        numberOfLines={1}
      >
        {label}
      </AppText>
      {rightIcon}
    </View>
  );

  // A label with nothing to press is plain text: no button role, no haptic.
  if (!onPress) {
    return (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={accessibilityLabel ?? label}
        style={[styles.chip, chipStyle, style]}
      >
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      aria-selected={accessibilityRole === "tab" ? selected : undefined}
      onPress={() => {
        selectHaptic();
        onPress();
      }}
      testID={testID}
      style={[styles.chip, chipStyle, style]}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderWidth: 1,
  },
});
