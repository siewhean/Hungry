import type { ImageSourcePropType } from "react-native";
import { ScrollView, StyleSheet, View } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText, Badge, Button } from "@/components/ui";
import { HUNGRY_PLUS_MONTHLY_DROPS } from "@/features/paywall/hungryPlusCatalog";
import { MunchyMascot } from "@/features/paywall/MunchyMascot";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { EASE_OUT } from "@/lib/motion/presets";
import { useMascotStore } from "@/store/useMascotStore";
import { useHungryTheme } from "@/theme";

interface HungryPlusWelcomeSplashProps {
  munchyRivSource?: number;
  munchyFallbackImage?: ImageSourcePropType;
  onStartTour: () => void;
  onFinish: () => void;
}

/**
 * Post-join celebratory splash inspired by Nudge Plus ("YOU'RE IN" -> "Welcome to Hungry+").
 * Lets new members launch the 6-step guided tour or jump straight back into Hungry.
 */
export function HungryPlusWelcomeSplash({
  munchyRivSource,
  munchyFallbackImage,
  onStartTour,
  onFinish,
}: HungryPlusWelcomeSplashProps) {
  const { componentCornerCurve, componentRadii, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const equippedCostumeSlug = useMascotStore((state) => state.equippedCostumeSlug);
  const currentDrop = HUNGRY_PLUS_MONTHLY_DROPS[0];

  return (
    <SafeAreaView
      testID="hungry-plus-welcome-splash"
      style={[styles.safe, { backgroundColor: palette.bg }]}
      edges={["top", "left", "right", "bottom"]}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: spacing[6],
          paddingVertical: spacing[6],
          gap: spacing[5],
        }}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          entering={
            reduceMotion
              ? FadeIn.duration(150)
              : ZoomIn.duration(240)
                  .withInitialValues({ transform: [{ scale: 0.95 }] })
                  .easing(EASE_OUT)
          }
          style={[
            styles.stage,
            {
              backgroundColor: palette.orangeLight,
              borderRadius: radii.pill,
              borderColor: palette.border,
              borderWidth: 1,
            },
          ]}
        >
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: 248,
              height: 248,
              borderRadius: 124,
              borderWidth: 1.5,
              borderColor: palette.orange,
              opacity: 0.14,
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: 276,
              height: 276,
              borderRadius: 138,
              borderWidth: 1,
              borderColor: palette.orange,
              opacity: 0.08,
            }}
          />
          <MunchyMascot
            rivSource={munchyRivSource}
            fallbackImage={munchyFallbackImage}
            costumeSlug={equippedCostumeSlug}
            mood="excited"
            size={224}
            entrance="hop"
            showAura
            interactive
          />
        </Animated.View>

        <View style={{ alignItems: "center", gap: spacing[2] }}>
          <Badge label="YOU'RE IN" tone="orange" />
          <AppText variant="displaySm" accessibilityRole="header" style={{ textAlign: "center" }}>
            Welcome to Hungry+
          </AppText>
          <AppText variant="body" tone="secondary" style={{ textAlign: "center", maxWidth: 300 }}>
            Your 7 AM Plus Tingkat, Home Screen widgets, and monthly Munchy drops are ready.
          </AppText>
        </View>

        <View
          style={{
            width: "100%",
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderWidth: 1,
            borderRadius: componentRadii.card,
            borderCurve: componentCornerCurve.borderCurve,
            padding: spacing[4],
            gap: spacing[1],
          }}
        >
          <AppText variant="micro" style={{ color: palette.orangeText }}>
            {currentDrop.monthLabel} UNLOCKED
          </AppText>
          <AppText variant="h3">{currentDrop.title}</AppText>
          <AppText variant="bodySmall" tone="secondary">
            {currentDrop.subtitle}
          </AppText>
        </View>

        <View style={{ width: "100%", gap: spacing[3], marginTop: spacing[2] }}>
          <Button label="Show me around" onPress={onStartTour} />
          <Button label="Let's go" variant="ghost" onPress={onFinish} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  stage: {
    width: 248,
    height: 248,
    alignItems: "center",
    justifyContent: "center",
  },
});
