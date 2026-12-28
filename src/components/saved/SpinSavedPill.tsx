import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { PressableScale } from "@/components/ui/PressableScale";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useHungryTheme } from "@/theme";

/** What the list under it needs to scroll its last row clear. */
export const SPIN_PILL_HEIGHT = 48;

/** "Can't decide? Spin", floating over the saved list: fills the Hungry Wheel with it. */
export function SpinSavedPill({ onPress }: { onPress: () => void }) {
  const { componentSizes, palette, radii, shadows, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  // The iOS tab bar floats over the page; the other one sits under it.
  const tabBar =
    Platform.OS === "ios" && FEATURE_FLAGS.nativeTabBarEnabled
      ? componentSizes.bottomTabBar + insets.bottom
      : 0;
  return (
    <View
      pointerEvents="box-none"
      style={{
        alignItems: "center",
        bottom: tabBar + spacing[4],
        left: 0,
        position: "absolute",
        right: 0,
      }}
    >
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="Can't decide? Spin"
        accessibilityHint="Fills the Hungry Wheel with your saved stalls that are open"
        onPress={onPress}
        style={{
          alignItems: "center",
          backgroundColor: palette.text,
          borderRadius: radii.pill,
          flexDirection: "row",
          gap: spacing[2],
          minHeight: SPIN_PILL_HEIGHT,
          paddingHorizontal: spacing[5],
          ...shadows.floating,
        }}
      >
        <AppSymbol name="wheel" size={18} color={palette.bg} />
        <AppText variant="bodyBold" style={{ color: palette.bg }}>
          Can&apos;t decide? Spin
        </AppText>
      </PressableScale>
    </View>
  );
}
