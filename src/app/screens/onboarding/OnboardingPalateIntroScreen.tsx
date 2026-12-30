import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { Mascot } from "@/components/onboarding/Mascot";
import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AccessibleImage, AppText, Button } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import {
  LAKSA_STANDARD,
  SENSITIVE_DINER,
  TOLERANT_DINER,
  laksaFeltBy,
} from "@/features/onboarding/palateInsight";
import { tasteSliderFoodImage } from "@/features/onboarding/tasteSliderFoods";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { tapHaptic } from "@/lib/haptics";
import { SPRING_DEFAULT } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingPalateIntro">;

const MAX_BAR_HEIGHT = 128;

function AnimatedBarColumn({
  name,
  felt,
  color,
  reduceMotion,
}: {
  name: string;
  felt: number;
  color: string;
  reduceMotion: boolean;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const targetHeight = Math.max(36, Math.round((felt / 10) * MAX_BAR_HEIGHT));
  const barHeight = useSharedValue(reduceMotion ? targetHeight : 16);

  useEffect(() => {
    if (reduceMotion) {
      barHeight.value = targetHeight;
      return;
    }
    barHeight.value = withSpring(targetHeight, SPRING_DEFAULT);
  }, [barHeight, reduceMotion, targetHeight]);

  const barStyle = useAnimatedStyle(() => ({
    height: barHeight.value,
  }));

  return (
    <View
      accessible
      accessibilityLabel={`${name} feels it as ${felt} out of 10`}
      style={{ alignItems: "center", flex: 1, gap: spacing[1.5], justifyContent: "flex-end" }}
    >
      <AppText variant="h2" style={{ color, fontVariant: ["tabular-nums"] }}>
        {`${felt}/10`}
      </AppText>
      <View
        style={{
          height: MAX_BAR_HEIGHT,
          justifyContent: "flex-end",
          width: "68%",
        }}
      >
        <Animated.View
          style={[
            {
              backgroundColor: color,
              borderRadius: radii.md,
              width: "100%",
            },
            barStyle,
          ]}
        />
      </View>
      <View style={{ alignItems: "center", gap: 2 }}>
        <AppText variant="bodyBold" style={{ color: palette.text }}>
          {name}
        </AppText>
        <AppText variant="micro" tone="secondary">
          feels it as
        </AppText>
      </View>
    </View>
  );
}

/** Show how the same dish can taste different to two people. */
export function OnboardingPalateIntroScreen({ navigation }: Props) {
  useOnboardingScreenViewed("palate-intro");
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const laksaImage = tasteSliderFoodImage("laksa");

  return (
    <OnboardingFrame
      screen="palate-intro"
      onBack={() => navigation.goBack()}
      footer={
        <Button
          label="Continue"
          onPress={() => {
            tapHaptic();
            navigation.navigate(nextOnboardingRoute("OnboardingPalateIntro", true));
          }}
        />
      }
    >
      <MascotLine pose="thinking" lineId="palate-intro" text="Same laksa, two tongues." />
      <AppText variant="body" tone="secondary">
        A laksa is {LAKSA_STANDARD}/10 spicy for everyone. How it feels depends on the person.
      </AppText>

      <View
        style={{
          backgroundColor: palette.bgSoft,
          borderRadius: radii.xl,
          gap: spacing[4],
          padding: spacing[4],
        }}
      >
        <View
          style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}
        >
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2.5] }}>
            {laksaImage ? (
              <AccessibleImage
                decorative
                source={laksaImage}
                contentFit="contain"
                style={{ height: 48, width: 48 }}
              />
            ) : null}
            <View>
              <AppText variant="micro" tone="secondary" style={{ letterSpacing: 0.5 }}>
                SPICE PERCEPTION
              </AppText>
              <AppText variant="bodyBold">Katong Laksa · {LAKSA_STANDARD}/10</AppText>
            </View>
          </View>
          <Mascot pose="thinking" size={34} />
        </View>

        <View
          style={{
            alignItems: "flex-end",
            flexDirection: "row",
            gap: spacing[4],
            paddingTop: spacing[2],
          }}
        >
          <AnimatedBarColumn
            name={SENSITIVE_DINER.name}
            felt={laksaFeltBy(SENSITIVE_DINER.level)}
            color={palette.orange}
            reduceMotion={reduceMotion}
          />
          <AnimatedBarColumn
            name={TOLERANT_DINER.name}
            felt={laksaFeltBy(TOLERANT_DINER.level)}
            color={palette.teal}
            reduceMotion={reduceMotion}
          />
        </View>

        <AppText variant="bodySmall" tone="secondary" style={{ textAlign: "center" }}>
          Your picks help us learn what tastes right to you.
        </AppText>
      </View>
    </OnboardingFrame>
  );
}
