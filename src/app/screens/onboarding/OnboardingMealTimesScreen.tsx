import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { View } from "react-native";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { OnboardingOptionRow } from "@/components/onboarding/OnboardingOptionRow";
import { AppText, Button, Chip } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { flushOnboardingAnswers } from "@/features/onboarding/flushOnboardingAnswers";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import {
  MEAL_KEYS,
  MEAL_LABELS,
  MEAL_TIME_OPTIONS,
  formatMealTime,
  setMealTime,
  toggleMeal,
  type MealKey,
  type MealTimes,
} from "@/features/onboarding/mealTimes";
import { tapHaptic } from "@/lib/haptics";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { reportError } from "@/lib/monitoring/reportError";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingMealTimes">;

const MEAL_SUBTITLES: Record<MealKey, string> = {
  breakfast: "Morning kopi, toast & hawker starts",
  lunch: "Midday hawker & office picks",
  dinner: "Evening meals & supper spots",
  supper: "Late-night cravings",
};

/**
 * Screen 5: which meals the person usually eats out, and when. The lunch and dinner times set when
 * the meal-picks push arrives. Optional; Continue is always on.
 */
export function OnboardingMealTimesScreen({ navigation, route }: Props) {
  useOnboardingScreenViewed("meal-times");
  const { spacing } = useHungryTheme();
  const isSettings = route.params?.mode === "settings";
  const [times, setTimes] = useState<MealTimes>(
    () => useOnboardingAnswersStore.getState().mealTimes,
  );

  const next = () => {
    tapHaptic();
    useOnboardingAnswersStore.getState().setMealTimes(times);
    if (isSettings) {
      const userId = useSessionStore.getState().authenticatedUserId;
      if (userId) {
        void flushOnboardingAnswers(userId).catch((error) => {
          reportError(error, {
            screen: "onboarding_meal_times",
            action: "flush_onboarding_answers",
          });
        });
      }
      useUIStore.getState().showToast({ message: "Meal times updated.", tone: "success" });
      navigation.goBack();
      return;
    }
    navigation.navigate(nextOnboardingRoute("OnboardingMealTimes", true));
  };

  return (
    <OnboardingFrame
      screen="meal-times"
      onBack={() => navigation.goBack()}
      footer={<Button label={isSettings ? "Save" : "Continue"} onPress={next} />}
    >
      <MascotLine pose="clipboard" lineId="meal-times" text="When do you usually eat out?" />
      <AppText variant="bodySmall" tone="secondary">
        Pick any. I can send lunch and dinner picks about 45 minutes before, if you turn them on
        later.
      </AppText>
      <View style={{ gap: spacing[2.5] }}>
        {MEAL_KEYS.map((meal) => {
          const active = Boolean(times[meal]);
          return (
            <View key={meal} style={{ gap: spacing[2] }}>
              <OnboardingOptionRow
                role="checkbox"
                label={MEAL_LABELS[meal]}
                description={MEAL_SUBTITLES[meal]}
                accessibilityLabel={`Meal ${MEAL_LABELS[meal]}`}
                selected={active}
                onPress={() => setTimes((current) => toggleMeal(current, meal))}
              />
              {active ? (
                <View style={{ gap: spacing[1.5], paddingLeft: spacing[2] }}>
                  <AppText variant="micro" tone="secondary">
                    {MEAL_LABELS[meal]} usually starts at
                  </AppText>
                  <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
                    {MEAL_TIME_OPTIONS[meal].map((time) => (
                      <Chip
                        key={time}
                        label={formatMealTime(time)}
                        accessibilityLabel={`${MEAL_LABELS[meal]} at ${formatMealTime(time)}`}
                        selected={times[meal] === time}
                        onPress={() => setTimes((current) => setMealTime(current, meal, time))}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </OnboardingFrame>
  );
}
