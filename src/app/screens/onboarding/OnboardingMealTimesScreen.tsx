import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Check } from "@/components/ui/appSymbolIcons";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { MealRhythmDial } from "@/components/onboarding/MealRhythmDial";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AppSymbol, AppText, Button, PressableScale } from "@/components/ui";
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
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic, tapHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { SPRING_FLICK, SPRING_SNAPPY } from "@/lib/motion/presets";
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

function AnimatedMealTile({
  meal,
  active,
  isEditing,
  selectedBg,
  timeLabel,
  reduceMotion,
  onPress,
}: {
  meal: MealKey;
  active: boolean;
  isEditing: boolean;
  selectedBg: string;
  timeLabel: string;
  reduceMotion: boolean;
  onPress: () => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const checkScale = useSharedValue(active ? 1 : 0.4);
  const checkOpacity = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    const targetScale = active ? 1 : 0.4;
    const targetOpacity = active ? 1 : 0;
    if (reduceMotion) {
      checkScale.value = targetScale;
      checkOpacity.value = targetOpacity;
      return;
    }
    checkScale.value = withSpring(targetScale, active ? SPRING_FLICK : SPRING_SNAPPY);
    checkOpacity.value = withSpring(targetOpacity, SPRING_SNAPPY);
  }, [active, checkOpacity, checkScale, reduceMotion]);

  const checkStyle = useAnimatedStyle(() => ({
    opacity: checkOpacity.value,
    transform: [{ scale: checkScale.value }],
  }));

  return (
    <PressableScale
      scaleTo={0.96}
      accessibilityRole="checkbox"
      accessibilityLabel={`Meal ${MEAL_LABELS[meal]}`}
      accessibilityState={{ checked: active }}
      onPress={onPress}
      style={{
        backgroundColor: active ? selectedBg : palette.bgSoft,
        borderColor: isEditing ? palette.orange : active ? selectedBg : palette.border,
        borderRadius: radii.lg,
        borderWidth: isEditing ? 2 : 1,
        gap: 2,
        justifyContent: "space-between",
        minHeight: 68,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[2],
        width: "48.5%",
      }}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          justifyContent: "space-between",
        }}
      >
        <AppText variant="bodyBold" style={{ color: active ? palette.white : palette.text }}>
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
          <Animated.View style={checkStyle}>
            <AppSymbol name="checkmark" fallback={Check} size={11} color={selectedBg} />
          </Animated.View>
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
        {timeLabel}
      </AppText>
    </PressableScale>
  );
}

/**
 * Screen 4: which meals the person usually eats out, and when. Uses an orbiting 24-hour radial
 * dial, 2x2 tactile Bento grid, and sliding-pill time dock so all 4 meals fit without scrolling.
 */
export function OnboardingMealTimesScreen({ navigation, route }: Props) {
  useOnboardingScreenViewed("meal-times");
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const isSettings = route.params?.mode === "settings";
  const [times, setTimes] = useState<MealTimes>(
    () => useOnboardingAnswersStore.getState().mealTimes,
  );
  const [focusedMeal, setFocusedMeal] = useState<MealKey | null>(
    () => MEAL_KEYS.find((meal) => Boolean(times[meal])) ?? null,
  );
  const [dockRowWidth, setDockRowWidth] = useState(0);

  const activeMeals = MEAL_KEYS.filter((meal) => Boolean(times[meal]));
  const editingMeal = focusedMeal && times[focusedMeal] ? focusedMeal : (activeMeals[0] ?? null);

  const selectedTimeIndex = editingMeal
    ? Math.max(
        0,
        MEAL_TIME_OPTIONS[editingMeal].findIndex((t) => t === times[editingMeal]),
      )
    : 0;
  const optionCount = editingMeal ? MEAL_TIME_OPTIONS[editingMeal].length : 4;
  const pillGap = spacing[1.5];
  const slotWidth =
    dockRowWidth > 0 ? (dockRowWidth - pillGap * (optionCount - 1)) / optionCount : 0;

  const pillX = useSharedValue(0);
  const dockShiftY = useSharedValue(0);
  const dockOpacity = useSharedValue(1);

  useEffect(() => {
    const targetX = selectedTimeIndex * (slotWidth + pillGap);
    if (reduceMotion) {
      pillX.value = targetX;
      return;
    }
    pillX.value = withSpring(targetX, SPRING_SNAPPY);
  }, [pillGap, pillX, reduceMotion, selectedTimeIndex, slotWidth]);

  useEffect(() => {
    if (reduceMotion || !editingMeal) {
      dockShiftY.value = 0;
      dockOpacity.value = 1;
      return;
    }
    dockShiftY.value = 5;
    dockOpacity.value = 0.65;
    dockShiftY.value = withSpring(0, SPRING_SNAPPY);
    dockOpacity.value = withSpring(1, SPRING_SNAPPY);
  }, [dockOpacity, dockShiftY, editingMeal, reduceMotion]);

  const slidingPillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  const dockContentStyle = useAnimatedStyle(() => ({
    opacity: dockOpacity.value,
    transform: [{ translateY: dockShiftY.value }],
  }));

  const handleToggleMeal = (meal: MealKey) => {
    selectHaptic();
    const nextTimes = toggleMeal(times, meal);
    setTimes(nextTimes);
    if (nextTimes[meal]) {
      setFocusedMeal(meal);
    } else if (focusedMeal === meal) {
      setFocusedMeal(MEAL_KEYS.find((m) => Boolean(nextTimes[m])) ?? null);
    }
  };

  const handleDialSelect = (meal: MealKey) => {
    selectHaptic();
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
            return (
              <AnimatedMealTile
                key={meal}
                meal={meal}
                active={active}
                isEditing={editingMeal === meal}
                selectedBg={selectedBg}
                timeLabel={active && times[meal] ? formatMealTime(times[meal]!) : MEAL_HINTS[meal]}
                reduceMotion={reduceMotion}
                onPress={() => handleToggleMeal(meal)}
              />
            );
          })}
        </View>

        {/* Fixed-height sliding-pill time picker dock */}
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
            <Animated.View style={[{ gap: spacing[2] }, dockContentStyle]}>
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
                          onPress={() => {
                            selectHaptic();
                            setFocusedMeal(meal);
                          }}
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
                onLayout={(event) => setDockRowWidth(event.nativeEvent.layout.width)}
                style={{
                  flexDirection: "row",
                  gap: pillGap,
                  position: "relative",
                }}
              >
                {slotWidth > 0 ? (
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      {
                        backgroundColor: selectedBg,
                        borderRadius: radii.pill,
                        bottom: 0,
                        left: 0,
                        position: "absolute",
                        top: 0,
                        width: slotWidth,
                      },
                      slidingPillStyle,
                    ]}
                  />
                ) : null}
                {MEAL_TIME_OPTIONS[editingMeal].map((time) => {
                  const selected = times[editingMeal] === time;
                  return (
                    <Pressable
                      key={time}
                      accessibilityRole="button"
                      accessibilityLabel={`${MEAL_LABELS[editingMeal]} at ${formatMealTime(time)}`}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        selectHaptic();
                        setTimes((current) => setMealTime(current, editingMeal, time));
                      }}
                      style={{
                        alignItems: "center",
                        backgroundColor:
                          slotWidth === 0 && selected
                            ? selectedBg
                            : slotWidth === 0
                              ? palette.surface
                              : "transparent",
                        borderColor: selected ? "transparent" : palette.border,
                        borderRadius: radii.pill,
                        borderWidth: selected ? 0 : 1,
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
            </Animated.View>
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
