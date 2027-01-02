import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { AreaChips } from "@/components/onboarding/AreaChips";
import { Landing } from "@/components/onboarding/Landing";
import { MascotLine } from "@/components/onboarding/MascotLine";
import { MealTable } from "@/components/onboarding/MealTable";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { SampleNotification } from "@/components/onboarding/SampleNotification";
import { AppText, Button, Chip } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { flushOnboardingAnswers } from "@/features/onboarding/flushOnboardingAnswers";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import {
  MEAL_KEYS,
  MEAL_LABELS,
  MEAL_TIME_OPTIONS,
  PUSHED_MEALS,
  formatMealTime,
  previewMeal,
  setMealTime,
  toggleMeal,
  type MealKey,
  type MealTimes,
} from "@/features/onboarding/mealTimes";
import { suggestUsualArea } from "@/features/onboarding/usualArea";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { reportError } from "@/lib/monitoring/reportError";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { SORTED_SINGAPORE_AREAS, type SingaporeArea } from "./singaporeAreas";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingMealTimes">;

/**
 * Screen 4: which meals the person usually eats out, and when. The lunch and dinner times set when
 * the meal-picks push arrives, and the area sets where its dish comes from, so the sample
 * notification shows both as they change. Optional; Continue is always on.
 */
export function OnboardingMealTimesScreen({ navigation, route }: Props) {
  useOnboardingScreenViewed("meal-times");
  const { spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const isSettings = route.params?.mode === "settings";
  const [times, setTimes] = useState<MealTimes>(
    () => useOnboardingAnswersStore.getState().mealTimes,
  );
  const [pointAt, setPointAt] = useState<MealKey | null>(
    () => MEAL_KEYS.find((meal) => times[meal]) ?? null,
  );
  const usualAreaIds = useOnboardingAnswersStore((state) => state.usualAreaIds);
  const toggleUsualArea = useOnboardingAnswersStore((state) => state.toggleUsualArea);
  // From the location step they just answered, so most people have nothing to type.
  const [suggestedArea] = useState(() => suggestUsualArea(useLocationStore.getState()));
  const [choosingArea, setChoosingArea] = useState(false);

  const savedAreas = usualAreaIds
    .map((id) => SORTED_SINGAPORE_AREAS.find((area) => area.id === id))
    .filter((area): area is SingaporeArea => Boolean(area));
  // Once they open the list, only what is ticked there counts.
  const areas =
    savedAreas.length > 0 || choosingArea || !suggestedArea ? savedAreas : [suggestedArea];
  // The meal picked last, when it is one that gets a notification.
  const preview =
    pointAt && PUSHED_MEALS.includes(pointAt) && times[pointAt]
      ? { meal: pointAt, time: times[pointAt] }
      : previewMeal(times);

  const toggle = (meal: MealKey) => {
    const nextTimes = toggleMeal(times, meal);
    setTimes(nextTimes);
    setPointAt(
      nextTimes[meal] ? meal : (MEAL_KEYS.findLast((key) => Boolean(nextTimes[key])) ?? null),
    );
  };

  const openAreas = () => {
    tapHaptic();
    if (savedAreas.length === 0 && suggestedArea) toggleUsualArea(suggestedArea.id);
    setChoosingArea(true);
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
    // Keep the area only when a notification will use it; the sample showed them which one.
    const [firstArea] = areas;
    if (preview && firstArea) {
      if (savedAreas.length === 0) toggleUsualArea(firstArea.id);
      const location = useLocationStore.getState();
      if (getEffectiveLocation(location).isApproximate && !location.manualLocation) {
        location.setManualSelection(firstArea.name, firstArea.coordinate);
      }
    }
    navigation.navigate(nextOnboardingRoute("OnboardingMealTimes", true));
  };

  return (
    <OnboardingFrame
      screen={isSettings ? undefined : "meal-times"}
      onBack={() => navigation.goBack()}
      footer={<Button label={isSettings ? "Save" : "Continue"} onPress={next} />}
    >
      <MascotLine pose="clipboard" lineId="meal-times" text="When do you usually eat out?" />
      <AppText variant="bodySmall" tone="secondary">
        {isSettings ? "" : "Optional. "}I can send a lunch or dinner pick about 45 minutes before.
      </AppText>
      <MealTable
        times={times}
        pointAt={pointAt}
        onToggle={toggle}
        size={Math.min(width - spacing[6], 280)}
      />
      {preview ? (
        <Landing key={preview.meal} delay={120} fromY={-24} fromScale={0.94} onLand={confirmHaptic}>
          <SampleNotification
            meal={preview.meal}
            time={preview.time}
            areaName={areas.map(({ name }) => name).join(" or ") || undefined}
          />
        </Landing>
      ) : null}
      {preview && !isSettings && !choosingArea ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Lunch and dinner picks come from stalls near the areas you pick"
          onPress={openAreas}
          style={{ alignSelf: "flex-start", justifyContent: "center", minHeight: 44 }}
        >
          <AppText variant="bodyBold" tone="accent">
            {areas.length > 0 ? "Change area" : "Choose where you eat"}
          </AppText>
        </Pressable>
      ) : null}
      {preview && !isSettings && choosingArea ? (
        <View style={{ gap: spacing[2] }}>
          <AppText variant="bodyBold">Where should the dish be?</AppText>
          <AppText variant="bodySmall" tone="secondary">
            Near work or home. Pick up to 3.
          </AppText>
          <AreaChips selected={usualAreaIds} onToggle={({ id }) => toggleUsualArea(id)} />
        </View>
      ) : null}
      {MEAL_KEYS.filter((meal) => times[meal]).map((meal) => (
        <View key={meal}>
          <AppText variant="bodyBold">{MEAL_LABELS[meal]} usually starts at</AppText>
          <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
            {MEAL_TIME_OPTIONS[meal].map((time) => (
              <Chip
                key={time}
                label={formatMealTime(time)}
                accessibilityLabel={`${MEAL_LABELS[meal]} at ${formatMealTime(time)}`}
                selected={times[meal] === time}
                onPress={() => {
                  setTimes((current) => setMealTime(current, meal, time));
                  setPointAt(meal);
                }}
              />
            ))}
          </View>
        </View>
      ))}
    </OnboardingFrame>
  );
}
