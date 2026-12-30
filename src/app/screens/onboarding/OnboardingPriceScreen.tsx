import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { FoodSwapStage } from "@/components/onboarding/FoodSwapStage";
import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { TasteSlider } from "@/components/onboarding/TasteSlider";
import { AppText, Button } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import {
  PRICE_STOPS,
  budgetForSliderValue,
  priceBubble,
  sliderValueForBudget,
} from "@/features/onboarding/priceStops";
import { nearestStopIndex } from "@/features/onboarding/tasteSliderStops";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { tapHaptic } from "@/lib/haptics";
import { SPRING_SNAPPY } from "@/lib/motion/presets";
import { useOnboardingDraftStore } from "@/store/useOnboardingDraftStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingPrice">;

/** The most the person would happily pay for one dish. */
export function OnboardingPriceScreen({ navigation }: Props) {
  useOnboardingScreenViewed("price");
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [value, setValue] = useState(() =>
    sliderValueForBudget(useProfileStore.getState().profile.maxDishBudget),
  );
  const [live, setLive] = useState(value);
  const stopIndex = nearestStopIndex(live);
  const stop = PRICE_STOPS[stopIndex]!;
  const tierScale = useSharedValue(1);
  useEffect(() => {
    if (reduceMotion) return;
    tierScale.value = 0.92;
    tierScale.value = withSpring(1, SPRING_SNAPPY);
  }, [reduceMotion, stopIndex, tierScale]);
  const tierStyle = useAnimatedStyle(() => ({
    transform: [{ scale: tierScale.value }],
  }));
  const tierLabel =
    stopIndex === 0
      ? "Hawker steals"
      : stopIndex <= 2
        ? "Everyday favourites"
        : stopIndex === 3
          ? "Cafes & malls"
          : "No cap · Show everything";

  const next = () => {
    tapHaptic();
    const budget = budgetForSliderValue(value);
    useProfileStore.getState().setMaxDishBudget(budget, { surface: "onboarding" });
    // The resume draft keeps the choice too, in case the app closes before the account step.
    const draft = useOnboardingDraftStore.getState();
    if (draft.dietary) draft.rememberDietary({ ...draft.dietary, maxDishBudget: budget ?? null });
    navigation.navigate(nextOnboardingRoute("OnboardingPrice", true));
  };

  const isDark = colorScheme === "dark";

  return (
    <OnboardingFrame
      screen="price"
      onBack={() => navigation.goBack()}
      footer={<Button label="Continue" onPress={next} />}
    >
      <MascotLine
        small
        pose="clipboard"
        lineId="price"
        reactionKey={value}
        text="What would you pay for one dish?"
      />
      <View
        style={{
          backgroundColor: isDark ? palette.surface : palette.orangeLight,
          borderColor: isDark ? palette.border : "transparent",
          borderRadius: radii.xl,
          borderWidth: isDark ? 1 : 0,
          flex: 1,
          gap: spacing[3],
          justifyContent: "space-between",
          padding: spacing[4],
        }}
      >
        <View style={{ alignItems: "center" }}>
          <Animated.View
            style={[
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[1],
              },
              tierStyle,
            ]}
          >
            <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "800" }}>
              {tierLabel}
            </AppText>
          </Animated.View>
        </View>

        <View style={{ alignItems: "center" }}>
          <FoodSwapStage
            stops={PRICE_STOPS}
            stopIndex={stopIndex}
            reduceMotion={reduceMotion}
            size={Math.min(248, Math.round(width * 0.62))}
          />
        </View>

        <View style={{ gap: spacing[1] }}>
          <TasteSlider
            value={value}
            bubbleLabel={priceBubble}
            onMove={setLive}
            onSettle={(settled) => {
              setValue(settled);
              setLive(settled);
            }}
            accessibilityLabel="Most you would pay for one dish"
            accessibilityValueText={`${stop.caption}, like ${stop.dish}`}
          />
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <AppText variant="micro" tone="secondary">
              {PRICE_STOPS[0].caption}
            </AppText>
            <AppText variant="micro" tone="secondary">
              {PRICE_STOPS[PRICE_STOPS.length - 1]!.caption}
            </AppText>
          </View>
        </View>

        <AppText variant="bodySmall" tone="secondary" style={{ textAlign: "center" }}>
          I will hide dishes above this price. You can change it any time.
        </AppText>
      </View>
    </OnboardingFrame>
  );
}
