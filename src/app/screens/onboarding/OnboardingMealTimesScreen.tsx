import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Check } from "@/components/ui/appSymbolIcons";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { MealRhythmDial } from "@/components/onboarding/MealRhythmDial";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AppSymbol, AppText, Button } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { flushOnboardingAnswers } from "@/features/onboarding/flushOnboardingAnswers";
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
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { tapHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingMealTimes">;

const MEAL_HINTS: Record<MealKey, string> = {
  breakfast: "Kopi & toast",
  lunch: "Midday hawker",
  dinner: "Evening meals",
  supper: "Late-night bites",
};

/**
 * Screen 4: which meals the person usually eats out, and when. Uses a 24-hour radial dial +
 * 2x2 Bento grid + fixed-height time dock so all 4 meals fit without scrolling.
 */
export function OnboardingMealTimesScreen({ navigation, route }: Props) {
  useOnboardingScreenViewed("meal-times");
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const isSettings = route.params?.mode === "settings";
  const [times, setTimes] = useState<MealTimes>(
    () => useOnboardingAnswersStore.getState().mealTimes,
  );
  const [focusedMeal, setFocusedMeal] = useState<MealKey | null>(
    () => MEAL_KEYS.find((meal) => Boolean(times[meal])) ?? null,
  );

  const activeMeals = MEAL_KEYS.filter((meal) => Boolean(times[meal]));
  const editingMeal = focusedMeal && times[focusedMeal] ? focusedMeal : (activeMeals[0] ?? null);

  const handleToggleMeal = (meal: MealKey) => {
    tapHaptic();
    const nextTimes = toggleMeal(times, meal);
    setTimes(nextTimes);
    if (nextTimes[meal]) {
      setFocusedMeal(meal);
    } else if (focusedMeal === meal) {
      setFocusedMeal(MEAL_KEYS.find((m) => Boolean(nextTimes[m])) ?? null);
    }
  };

  const handleDialSelect = (meal: MealKey) => {
    tapHaptic();
    if (times[meal]) {
      setFocusedMeal(meal);
    } else {
      const nextTimes = toggleMeal(times, meal);
      setTimes(nextTimes);
      setFocusedMeal(meal);
    }
  };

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

  const isDark = colorScheme === "dark";
  const selectedBg = isDark ? palette.orange : palette.navy;

  return (
    <OnboardingFrame
      screen="meal-times"
      onBack={() => navigation.goBack()}
      footer={<Button label={isSettings ? "Save" : "Continue"} onPress={next} />}
    >
      <View style={{ flex: 1, gap: spacing[2.5], justifyContent: "space-between" }}>
        <View style={{ gap: spacing[1] }}>
          <MascotLine
            small
            pose="clipboard"
            lineId="meal-times"
            text="When do you usually eat out?"
          />
          <AppText variant="micro" tone="secondary">
            Pick any. I can send lunch and dinner picks about 45 minutes before, if you turn them on
            later.
          </AppText>
        </View>

        <MealRhythmDial times={times} focusedMeal={editingMeal} onSelectMeal={handleDialSelect} />

        {/* 2x2 Bento Grid — fits all 4 meals cleanly without scrolling */}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: spacing[2],
            justifyContent: "space-between",
          }}
        >
          {MEAL_KEYS.map((meal) => {
            const active = Boolean(times[meal]);
            const isEditing = editingMeal === meal;
            return (
              <Pressable
                key={meal}
                accessibilityRole="checkbox"
                accessibilityLabel={`Meal ${MEAL_LABELS[meal]}`}
                accessibilityState={{ checked: active }}
                onPress={() => handleToggleMeal(meal)}
                style={({ pressed }) => ({
                  backgroundColor: active ? selectedBg : palette.bgSoft,
                  borderColor: isEditing ? palette.orange : active ? selectedBg : palette.border,
                  borderRadius: radii.lg,
                  borderWidth: isEditing ? 2 : 1,
                  gap: 2,
                  justifyContent: "space-between",
                  minHeight: 68,
                  opacity: pressed ? 0.85 : 1,
                  paddingHorizontal: spacing[3],
                  paddingVertical: spacing[2],
                  width: "48.5%",
                })}
              >
                <View
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <AppText
                    variant="bodyBold"
                    style={{ color: active ? palette.white : palette.text }}
                  >
                    {MEAL_LABELS[meal]}
                  </AppText>
                  <View
                    style={{
                      alignItems: "center",
                      backgroundColor: active ? palette.white : "transparent",
                      borderColor: active ? palette.white : palette.border,
                      borderRadius: radii.pill,
                      borderWidth: 1.5,
                      height: 18,
                      justifyContent: "center",
                      width: 18,
                    }}
                  >
                    {active ? (
                      <AppSymbol name="checkmark" fallback={Check} size={11} color={selectedBg} />
                    ) : null}
                  </View>
                </View>
                <AppText
                  variant="micro"
                  style={{
                    color: active ? palette.inverseTextSecondary : palette.textMuted,
                    fontWeight: active ? "700" : "400",
                  }}
                  numberOfLines={1}
                >
                  {active && times[meal] ? formatMealTime(times[meal]!) : MEAL_HINTS[meal]}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {/* Fixed-height single-row time picker dock */}
        <View
          style={{
            backgroundColor: palette.bgSoft,
            borderColor: palette.border,
            borderRadius: radii.lg,
            borderWidth: 1,
            gap: spacing[2],
            minHeight: 82,
            justifyContent: "center",
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[2],
          }}
        >
          {editingMeal ? (
            <>
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: spacing[1.5],
                  justifyContent: "space-between",
                }}
              >
                <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                  {`${MEAL_LABELS[editingMeal]} starts at`}
                </AppText>
                {activeMeals.length > 1 ? (
                  <View style={{ flexDirection: "row", gap: spacing[1] }}>
                    {activeMeals.map((meal) => {
                      const selected = meal === editingMeal;
                      return (
                        <Pressable
                          key={meal}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${MEAL_LABELS[meal]} time`}
                          onPress={() => setFocusedMeal(meal)}
                          style={{
                            backgroundColor: selected ? palette.orangeLight : palette.surface,
                            borderColor: selected ? palette.orange : palette.border,
                            borderRadius: radii.pill,
                            borderWidth: 1,
                            paddingHorizontal: spacing[2],
                            paddingVertical: 2,
                          }}
                        >
                          <AppText
                            variant="micro"
                            style={{
                              color: selected ? palette.orangeText : palette.textSecondary,
                              fontSize: 11,
                              fontWeight: "700",
                            }}
                          >
                            {MEAL_LABELS[meal]}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>
              <View
                style={{
                  flexDirection: "row",
                  gap: spacing[1.5],
                }}
              >
                {MEAL_TIME_OPTIONS[editingMeal].map((time) => {
                  const selected = times[editingMeal] === time;
                  return (
                    <Pressable
                      key={time}
                      accessibilityRole="button"
                      accessibilityLabel={`${MEAL_LABELS[editingMeal]} at ${formatMealTime(time)}`}
                      accessibilityState={{ selected }}
                      onPress={() => setTimes((current) => setMealTime(current, editingMeal, time))}
                      style={{
                        alignItems: "center",
                        backgroundColor: selected ? selectedBg : palette.surface,
                        borderColor: selected ? selectedBg : palette.border,
                        borderRadius: radii.pill,
                        borderWidth: 1,
                        flex: 1,
                        justifyContent: "center",
                        minHeight: 34,
                        paddingHorizontal: spacing[1],
                        paddingVertical: spacing[1],
                      }}
                    >
                      <AppText
                        variant="micro"
                        numberOfLines={1}
                        style={{
                          color: selected ? palette.white : palette.text,
                          fontSize: 12,
                          fontWeight: selected ? "800" : "600",
                        }}
                      >
                        {formatMealTime(time)}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <AppText variant="micro" tone="secondary" style={{ textAlign: "center" }}>
              Tap any meal above or on the dial to pick its usual time.
            </AppText>
          )}
        </View>
      </View>
    </OnboardingFrame>
  );
}
