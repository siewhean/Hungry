import type { ReactNode } from "react";
import { View } from "react-native";

import { AppText, CircularGlassButton } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface BrowseHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightSlot?: ReactNode;
}

/** Standardized top bar for Browse / QuickBites / Search sub-pages. */
export function BrowseHeader({ title, subtitle, onBack, rightSlot }: BrowseHeaderProps) {
  const { spacing } = useHungryTheme();
  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: spacing[3],
        minHeight: 48,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[1.5],
      }}
    >
      <CircularGlassButton icon="back" accessibilityLabel="Go back" onPress={onBack} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="h1" accessibilityRole="header" numberOfLines={1}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="micro" tone="secondary" numberOfLines={1}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {rightSlot}
    </View>
  );
}
