import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { AppSymbol, AppText } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  actionLabel?: string;
  onActionPress?: () => void;
  titleColor?: string;
  chevronColor?: string;
  testID?: string;
}

/**
 * Standardized editorial section header used across Discover, Search, Saved, and Browse surfaces.
 */
export function SectionHeader({
  title,
  subtitle,
  badge,
  actionLabel,
  onActionPress,
  titleColor,
  chevronColor,
  testID,
}: SectionHeaderProps) {
  const { palette, spacing } = useHungryTheme();
  const heading = (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
        <AppText
          variant="h2"
          accessibilityRole="header"
          numberOfLines={1}
          style={titleColor ? { color: titleColor, flexShrink: 1 } : { flexShrink: 1 }}
        >
          {title}
        </AppText>
        {badge}
      </View>
      {subtitle ? (
        <AppText variant="micro" tone="secondary" numberOfLines={1}>
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );

  if (!onActionPress) {
    return (
      <View
        testID={testID}
        style={{
          alignItems: "center",
          flexDirection: "row",
          justifyContent: "space-between",
          minHeight: 44,
        }}
      >
        {heading}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={actionLabel ?? `See all ${title}`}
      hitSlop={6}
      onPress={onActionPress}
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: spacing[2],
        justifyContent: "space-between",
        minHeight: 44,
      }}
    >
      {heading}
      <AppSymbol name="chevronRight" color={chevronColor ?? palette.textMuted} size={20} />
    </Pressable>
  );
}
