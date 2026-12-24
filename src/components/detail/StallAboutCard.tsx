import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui";
import { ChevronRightSymbol } from "@/components/stall/stallSymbols";
import { useHungryTheme } from "@/theme";

export type StallAboutRow = {
  id: string;
  /** "Call", "Website", "Address". */
  label: string;
  /** The phone number, street or site, when it helps to read it. */
  value?: string;
  icon: ReactNode;
  accessibilityLabel: string;
  accessibilityRole?: "button" | "link";
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
};

/** Plain rows in one card, each doing one thing. */
export function StallRows({ rows }: { rows: readonly StallAboutRow[] }) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  return (
    <View
      style={[
        {
          backgroundColor: palette.bgSoft,
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: StyleSheet.hairlineWidth,
          paddingHorizontal: spacing[4],
        },
        componentCornerCurve,
      ]}
    >
      {rows.map((row, index) => (
        <Pressable
          key={row.id}
          accessibilityRole={row.accessibilityRole ?? "button"}
          accessibilityLabel={row.accessibilityLabel}
          disabled={row.disabled}
          onPress={row.onPress}
          testID={row.testID}
          style={({ pressed }) => ({
            alignItems: "center",
            borderTopColor: palette.border,
            borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
            flexDirection: "row",
            gap: spacing[3],
            minHeight: 52,
            opacity: pressed ? 0.75 : 1,
            paddingVertical: spacing[2],
          })}
        >
          {row.icon}
          <View style={{ flex: 1 }}>
            <AppText variant="body">{row.label}</AppText>
            {row.value ? (
              <AppText variant="bodySmall" tone="secondary">
                {row.value}
              </AppText>
            ) : null}
          </View>
          <ChevronRightSymbol color={palette.textMuted} size={16} />
        </Pressable>
      ))}
    </View>
  );
}

/** Everything a diner looks up once: what the stall says about itself, where it is, how to reach it. */
export function StallAboutCard({
  description,
  rows,
  footer,
}: {
  description?: string;
  rows: readonly StallAboutRow[];
  footer?: ReactNode;
}) {
  const { spacing } = useHungryTheme();
  if (!description && rows.length === 0 && !footer) return null;
  return (
    <View testID="stall-about" style={{ gap: spacing[3] }}>
      <AppText variant="h2" accessibilityRole="header">
        About
      </AppText>
      {description ? (
        <AppText variant="body" tone="secondary">
          {description}
        </AppText>
      ) : null}
      {rows.length > 0 ? <StallRows rows={rows} /> : null}
      {footer}
    </View>
  );
}
