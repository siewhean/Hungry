import type { ReactNode } from "react";
import { View } from "react-native";

import { Landing } from "@/components/onboarding/Landing";
import { AppText } from "@/components/ui";
import { confirmHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

type Props = {
  /** The time on the lock screen, "11:15 am". */
  time: string;
  /** The notification that drops onto it. */
  children: ReactNode;
};

/** The top of a phone's lock screen with a notification landing on it. */
export function PhonePreview({ time, children }: Props) {
  const { palette, spacing } = useHungryTheme();
  const [clock] = time.split(" ");
  return (
    <View style={{ height: 290, overflow: "hidden" }}>
      <View
        style={{
          alignSelf: "center",
          backgroundColor: palette.orangeLight,
          borderColor: palette.navy,
          borderRadius: 44,
          borderWidth: 6,
          height: 420,
          maxWidth: 340,
          paddingHorizontal: spacing[2],
          paddingTop: spacing[2],
          width: "100%",
        }}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ alignItems: "center", gap: spacing[2] }}
        >
          <View
            style={{ backgroundColor: palette.navy, borderRadius: 11, height: 22, width: 80 }}
          />
          <AppText variant="display" style={{ fontSize: 60, lineHeight: 70 }}>
            {clock}
          </AppText>
        </View>
        <Landing delay={350} fromY={-110} fromScale={0.9} onLand={confirmHaptic}>
          {children}
        </Landing>
      </View>
    </View>
  );
}
