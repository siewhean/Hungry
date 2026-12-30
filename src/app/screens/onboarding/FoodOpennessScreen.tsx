import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingOptionRow } from "@/components/onboarding/OnboardingOptionRow";
import { type AppSymbolName, AppText, Button, CircularGlassButton } from "@/components/ui";
import { FOOD_OPENNESS_OPTIONS } from "@/constants/taste";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { DEFAULT_FOOD_OPENNESS, resolveFoodOpenness } from "@/lib/ai/exploration";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { FoodOpenness } from "@/types/domain";
import { OnboardingHeader } from "./OnboardingHeader";
import { OnboardingProgress, trackOnboardingStepViewed } from "./OnboardingProgress";
import type { OnboardingStackParamList } from "./OnboardingStack";
import {
  ONBOARDING_ACTIONS_BOTTOM_PADDING,
  ONBOARDING_ACTIONS_GAP,
  ONBOARDING_ACTIONS_HORIZONTAL_PADDING,
} from "./layoutConstants";

type Props = NativeStackScreenProps<OnboardingStackParamList, "FoodOpenness">;

const OPTION_ICONS: Record<FoodOpenness, AppSymbolName> = {
  favourites: "saved",
  mix: "shuffle",
  adventurous: "discover",
};

/** "How open are you to trying new food?" Sets the familiar-versus-new mix of recommendations. */
export function FoodOpennessScreen({ navigation, route }: Props) {
  const { palette, spacing } = useHungryTheme();
  const isSettings = route.params?.mode === "settings";
  const tasteProfile = useProfileStore((state) => state.profile.tasteProfile);
  const setFoodOpenness = useProfileStore((state) => state.setFoodOpenness);
  const showToast = useUIStore((state) => state.showToast);
  const [initialSelection] = useState<FoodOpenness>(() =>
    tasteProfile?.foodOpenness ? resolveFoodOpenness(tasteProfile) : DEFAULT_FOOD_OPENNESS,
  );
  const [selected, setSelected] = useState<FoodOpenness>(initialSelection);

  useEffect(() => {
    if (!isSettings) trackOnboardingStepViewed("openness");
  }, [isSettings]);

  const finish = (openness: FoodOpenness) => {
    setFoodOpenness(openness, isSettings ? "settings" : "onboarding", {
      changedFromDefault: openness !== initialSelection,
    });
    if (isSettings) {
      showToast({ message: "Recommendations updated.", tone: "success" });
      navigation.goBack();
      return;
    }
    navigation.navigate(nextOnboardingRoute("FoodOpenness"));
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: palette.bg }}
      edges={["top", "left", "right", "bottom"]}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[2],
          minHeight: spacing[16],
          paddingHorizontal: spacing[4],
          paddingVertical: spacing[2],
        }}
      >
        <CircularGlassButton
          icon="back"
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
        />
        {isSettings ? null : (
          <View style={{ flex: 1 }}>
            <OnboardingProgress step="openness" />
          </View>
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          gap: spacing[4],
          paddingHorizontal: spacing[5],
          paddingBottom: spacing[8],
        }}
      >
        {isSettings ? (
          <OnboardingHeader
            title="How open are you to trying new food?"
            subtitle="We use this to balance dishes you know with new ones. You can change it in Settings."
          />
        ) : (
          <View style={{ gap: spacing[2] }}>
            <MascotLine
              small
              pose="clipboard"
              lineId="openness"
              text="How open are you to trying new food?"
            />
            <AppText variant="bodySmall" tone="secondary">
              We use this to balance dishes you know with new ones. You can change it in Settings.
            </AppText>
          </View>
        )}

        <View accessibilityRole="radiogroup" style={{ gap: spacing[2.5] }}>
          {FOOD_OPENNESS_OPTIONS.map((option) => (
            <OnboardingOptionRow
              key={option.value}
              role="radio"
              label={option.label}
              description={option.description}
              leadingIcon={OPTION_ICONS[option.value]}
              selected={option.value === selected}
              accessibilityLabel={option.label}
              accessibilityHint={option.description}
              onPress={() => setSelected(option.value)}
            />
          ))}
        </View>
      </ScrollView>

      <View
        style={{
          gap: ONBOARDING_ACTIONS_GAP,
          paddingBottom: ONBOARDING_ACTIONS_BOTTOM_PADDING,
          paddingHorizontal: ONBOARDING_ACTIONS_HORIZONTAL_PADDING,
          paddingTop: spacing[3],
        }}
      >
        <Button label={isSettings ? "Save" : "Continue"} onPress={() => finish(selected)} />
      </View>
    </SafeAreaView>
  );
}
