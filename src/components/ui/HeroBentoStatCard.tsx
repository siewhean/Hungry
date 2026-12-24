import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { useHungryTheme } from "@/theme";

import { AppSymbol, type AppSymbolName } from "./AppSymbol";
import { AppText } from "./AppText";
import { GlassSurface } from "./GlassSurface";
import { PressableScale } from "./PressableScale";

export interface HeroBentoStatCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon?: AppSymbolName;
  iconColor?: string;
  valueColor?: string;
  variant?: "surface" | "glass";
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Reusable 2-column / grid Bento metric card (Apple Maps Detail, Nudge Profile,
 * Passport, and Hungry+ previews) with tabular numerals and optional GlassSurface.
 */
export function HeroBentoStatCard({
  title,
  value,
  subtitle,
  icon,
  iconColor,
  valueColor,
  variant = "surface",
  trailing,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: HeroBentoStatCardProps) {
  const { colorScheme, componentCornerCurve, componentRadii, palette, shadows, spacing } =
    useHungryTheme();

  const body = (
    <View style={{ padding: spacing[4], gap: spacing[1] }}>
      <View style={[styles.headerRow, { gap: spacing[1.5] }]}>
        {icon ? (
          <AppSymbol name={icon} size={15} color={iconColor ?? palette.textSecondary} />
        ) : null}
        <AppText variant="micro" tone="secondary" numberOfLines={1} style={styles.flex1}>
          {title}
        </AppText>
        {trailing}
      </View>

      <AppText
        variant="h2"
        numberOfLines={1}
        style={[styles.tabular, { color: valueColor ?? palette.text }]}
      >
        {value}
      </AppText>

      {subtitle ? (
        <AppText variant="bodySmall" tone="muted" numberOfLines={1}>
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );

  const cardElement =
    variant === "glass" ? (
      <GlassSurface
        testID={onPress ? undefined : testID}
        variant="regular"
        borderRadius={componentRadii.card}
        style={[styles.card, style]}
      >
        {body}
      </GlassSurface>
    ) : (
      <View
        testID={onPress ? undefined : testID}
        style={[
          styles.card,
          {
            ...shadows.card,
            backgroundColor: palette.surface,
            borderColor: colorScheme === "dark" ? palette.glassBorderHighlight : palette.border,
            borderRadius: componentRadii.card,
            borderCurve: componentCornerCurve.borderCurve,
          },
          style,
        ]}
      >
        {body}
      </View>
    );

  if (!onPress) {
    return cardElement;
  }

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${title}: ${value}`}
      haptic
      onPress={onPress}
      style={styles.flex1}
    >
      {cardElement}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
    flex: 1,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  tabular: {
    fontVariant: ["tabular-nums"],
  },
});
