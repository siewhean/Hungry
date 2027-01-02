import { reportError } from "@/lib/monitoring/reportError";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { NavigationProp } from "@react-navigation/native";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { PhonePreview } from "@/components/onboarding/PhonePreview";
import { SampleNotification } from "@/components/onboarding/SampleNotification";
import { AppText, Button } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { flushOnboardingAnswers } from "@/features/onboarding/flushOnboardingAnswers";
import {
  DEFAULT_MEAL_TIME,
  MEAL_LABELS,
  formatMealTime,
  previewMeal,
  pushTimeFor,
} from "@/features/onboarding/mealTimes";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useSessionStore } from "@/store/useSessionStore";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { SORTED_SINGAPORE_AREAS } from "./singaporeAreas";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingMealPicks">;

/** Screen 21: offers a lunch or dinner nudge shortly before the person usually eats. */
export function OnboardingMealPicksScreen({ navigation }: Props) {
  useOnboardingScreenViewed("meal-picks");
  const mealTimes = useOnboardingAnswersStore((state) => state.mealTimes);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const hasSkippedTasteQuiz = useSessionStore((state) => state.hasSkippedTasteQuiz);
  // Lunch if they eat lunch out, then dinner; with neither picked the preview shows a lunch.
  const preview = previewMeal(mealTimes) ?? {
    meal: "lunch" as const,
    time: DEFAULT_MEAL_TIME.lunch,
  };
  const areaName = useOnboardingAnswersStore(({ usualAreaIds }) =>
    SORTED_SINGAPORE_AREAS.filter(({ id }) => usualAreaIds.includes(id))
      .map(({ name }) => name)
      .join(" or "),
  );
  const mealName = MEAL_LABELS[preview.meal].toLowerCase();

  // A signed-in user (a returning account) finishes here; a guest goes on to create the account.
  const finish = () => {
    if (!isAuthenticated) {
      navigation.navigate(nextOnboardingRoute("OnboardingMealPicks", true));
      return;
    }
    const session = useSessionStore.getState();
    const alreadyCompleted = session.hasCompletedOnboarding;
    session.completeOnboarding(hasSkippedTasteQuiz);
    if (session.authenticatedUserId) {
      void flushOnboardingAnswers(session.authenticatedUserId).catch((error: unknown) =>
        reportError(error, { screen: "OnboardingMealPicks", action: "flush_answers" }),
      );
    }
    if (alreadyCompleted) {
      navigation.getParent<NavigationProp<RootStackParamList>>()?.reset({
        index: 0,
        routes: [{ name: "MainTabs", params: { screen: "Home" } }],
      });
    }
  };

  // A yes here is only the wish: the phone's own prompt waits until the diner has saved or tried
  // something in the app (MealPicksCard on Home), so a "Don't Allow" is not spent before any food.
  const turnOn = () => {
    confirmHaptic();
    useOnboardingAnswersStore.getState().setWantsMealPicks(true);
    finish();
  };

  return (
    <OnboardingFrame
      screen="meal-picks"
      onBack={() => navigation.goBack()}
      footer={
        <>
          <Button label="Turn on meal picks" onPress={turnOn} />
          <Button
            label="Not now"
            variant="ghost"
            onPress={() => {
              tapHaptic();
              useOnboardingAnswersStore.getState().setWantsMealPicks(false);
              finish();
            }}
          />
        </>
      }
    >
      <MascotLine pose="phone" lineId="meal-picks" text={`Want a dish pick before ${mealName}?`} />
      <PhonePreview time={formatMealTime(pushTimeFor(preview.time))}>
        <SampleNotification meal={preview.meal} time={preview.time} areaName={areaName} />
      </PhonePreview>
      <AppText variant="bodySmall" tone="secondary">
        Your phone asks once you have saved your first dish. Only on days you have not opened Hungry
        yet, never more than once per meal, and off any time in Settings.
      </AppText>
    </OnboardingFrame>
  );
}
