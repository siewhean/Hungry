import type { ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";

import { CircularGlassButton } from "@/components/ui/CircularGlassButton";
import { useHungryTheme } from "@/theme";

type Props = {
  /** Absent when there is nothing to go back to (a relaunch straight into this step). */
  onBack?: () => void;
  backLabel?: string;
  backHint?: string;
  /** The progress bar; a page outside the flow (Settings, guest browsing) leaves it out. */
  children?: ReactNode;
};

/** The one header of every first-run page: a round back button with the progress bar beside it. */
export function OnboardingTopBar({ onBack, backLabel = "Back", backHint, children }: Props) {
  const { spacing } = useHungryTheme();
  const compact = useWindowDimensions().width < 360;
  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: spacing[2],
        minHeight: compact ? spacing[12] + spacing[1] : spacing[16],
        paddingHorizontal: compact ? spacing[2] : spacing[3],
        paddingVertical: compact ? spacing[1] : spacing[3],
      }}
    >
      {onBack ? (
        <CircularGlassButton
          icon="back"
          onPress={onBack}
          accessibilityLabel={backLabel}
          accessibilityHint={backHint}
        />
      ) : null}
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}
