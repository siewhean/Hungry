import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Check } from "@/components/ui/appSymbolIcons";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AppText, Button } from "@/components/ui";
import {
  LOADING_TIMEOUT_MS,
  TIP_INTERVAL_MS,
  tipAt,
  withTimeout,
} from "@/features/onboarding/loadingTips";
import { NEUTRAL_TASTE_PROFILE } from "@/constants/taste";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import {
  CRAVING_ARCHETYPES,
  cravingArchetypeToDishDetail,
} from "@/features/onboarding/cravingArchetypes";
import {
  onboardingSeedBase,
  rememberOnboardingSeed,
  seedTasteVectorFromOnboarding,
} from "@/features/onboarding/tasteSeed";
import { syncOnboardingSignalsToPreferenceV3 } from "@/features/onboarding/syncOnboardingToPreferenceV3";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { successHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { getSeenOnboardingDishes, loadOnboardingDishPool } from "./tastePicks";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingLoading">;

/**
 * The first two steps are answers already on the phone, so they show done at once; the last one is
 * the real request, and the screen moves on the moment it finishes. There is no timed wait.
 */
const STEPS = ["Reading your taste", "Checking your diet and budget", "Finding dishes near you"];

/** Screen 19: ranks the dishes. Leaves the stack when done, so Back from the results skips it. */
export function OnboardingLoadingScreen({ navigation }: Props) {
  useOnboardingScreenViewed("loading");
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tick, setTick] = useState(0);
  const [activeStepIndex, setActiveStepIndex] = useState(reduceMotion ? STEPS.length - 1 : 0);

  useEffect(() => {
    if (reduceMotion) {
      setActiveStepIndex(STEPS.length - 1);
      return;
    }
    setActiveStepIndex(0);
    const t1 = setTimeout(() => setActiveStepIndex(1), 160);
    const t2 = setTimeout(() => setActiveStepIndex(2), 340);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [attempt, reduceMotion]);

  useEffect(() => {
    let active = true;
    setFailed(false);
    withTimeout(loadOnboardingDishPool(), LOADING_TIMEOUT_MS)
      .then((poolDishes) => {
        if (!active) return;
        const { likedDishIds, passedDishIds } = useOnboardingAnswersStore.getState();
        const profileState = useProfileStore.getState();
        // The pool is cut to the budget, which is asked after the hearts: a dish that was hearted
        // or passed still counts when it no longer fits.
        const seenDishes = [
          ...CRAVING_ARCHETYPES.map(cravingArchetypeToDishDetail),
          ...getSeenOnboardingDishes(),
          ...poolDishes,
        ];
        const baseVector = onboardingSeedBase(profileState.profile.tasteVector);
        const hasEarlierSeed = baseVector !== profileState.profile.tasteVector;
        if (likedDishIds.length > 0 || passedDishIds.length > 0 || hasEarlierSeed) {
          const dishesById = new Map(seenDishes.map((dish) => [dish.id, dish]));
          const seeded = seedTasteVectorFromOnboarding({
            likedDishIds,
            passedDishIds,
            dishesById,
            baseVector,
          });
          rememberOnboardingSeed(baseVector, seeded.tasteVector);
          const nextTasteProfile = {
            ...(profileState.profile.tasteProfile ?? NEUTRAL_TASTE_PROFILE),
            vector: seeded.tasteVector,
            updatedAt: new Date().toISOString(),
          };
          useProfileStore.setState((state) => ({
            profile: {
              ...state.profile,
              tasteVector: seeded.tasteVector,
              tasteProfile: nextTasteProfile,
              hasSkippedTasteQuiz: !seeded.hasEnoughSignals,
            },
            tasteProfile: nextTasteProfile,
          }));
          useSessionStore.getState().setSkippedTasteQuiz(!seeded.hasEnoughSignals);
        }
        syncOnboardingSignalsToPreferenceV3({
          dishes: seenDishes,
          likedDishIds,
          passedDishIds,
          dietaryPreferences: useProfileStore.getState().profile.dietaryPreferences,
        });
        successHaptic();
        navigation.replace("OnboardingResults");
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "OnboardingLoading", action: "rank_dishes" });
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt, navigation]);

  useEffect(() => {
    const timer = setInterval(() => setTick((count) => count + 1), TIP_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <OnboardingFrame screen="loading" onBack={() => navigation.goBack()}>
      <MascotLine
        pose="cooking"
        lineId="loading"
        text="Give me a second. I am picking dishes for you."
      />
      <View style={{ gap: spacing[3], paddingVertical: spacing[3] }}>
        {STEPS.map((step, index) => {
          const done = index < activeStepIndex;
          const active = index === activeStepIndex;
          return (
            <View
              key={step}
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: spacing[3],
                opacity: index > activeStepIndex ? 0.45 : 1,
              }}
            >
              <View
                style={{ alignItems: "center", height: 24, justifyContent: "center", width: 24 }}
              >
                {done ? (
                  <AppSymbol
                    name="checkmark"
                    fallback={Check}
                    size={20}
                    color={palette.successText}
                  />
                ) : active && !failed ? (
                  <ActivityIndicator color={palette.orange} size="small" />
                ) : null}
              </View>
              <AppText variant={active ? "bodyBold" : "body"}>{step}</AppText>
            </View>
          );
        })}
      </View>
      {failed ? (
        <View style={{ alignItems: "flex-start", gap: spacing[2] }}>
          <AppText variant="bodySmall" tone="secondary">
            {"This is taking longer than it should. You can try again or carry on."}
          </AppText>
          <Button
            label="Try again"
            variant="secondary"
            fullWidth={false}
            onPress={() => setAttempt((count) => count + 1)}
          />
          <Button
            label="Carry on"
            variant="ghost"
            fullWidth={false}
            onPress={() => navigation.replace("OnboardingResults")}
          />
        </View>
      ) : (
        <View
          style={{
            backgroundColor: palette.orangeLight,
            borderRadius: radii.md,
            padding: spacing[3],
          }}
        >
          <AppText variant="bodySmall" accessibilityLiveRegion="polite">
            {tipAt(tick)}
          </AppText>
        </View>
      )}
    </OnboardingFrame>
  );
}
