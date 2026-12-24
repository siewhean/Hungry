import type { ReactNode } from "react";
import { View } from "react-native";

import { AppSymbol, AppText, IconButton } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface BrowseHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightSlot?: ReactNode;
}

/** Standardized top bar for Browse / QuickBites / Search sub-pages. */
export function BrowseHeader({ title, subtitle, onBack, rightSlot }: BrowseHeaderProps) {
  const { palette, spacing } = useHungryTheme();
  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: spacing[2],
        minHeight: 48,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[1.5],
      }}
    >
      <IconButton
        variant="ghost"
        accessibilityLabel="Go back"
        onPress={onBack}
        icon={<AppSymbol name="back" color={palette.text} size={22} />}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="h2" accessibilityRole="header" numberOfLines={1}>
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
