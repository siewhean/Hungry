import { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { NavigationProp } from "@react-navigation/native";
import { View } from "react-native";
import { Bell } from "@/components/ui/appSymbolIcons";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AccessibleImage, AppText, Button } from "@/components/ui";
import { tasteSliderFoodImage } from "@/features/onboarding/tasteSliderFoods";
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
import { reportError } from "@/lib/monitoring/reportError";
import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingMealPicks">;

/** Screen 14: offers a lunch or dinner nudge shortly before the person usually eats. */
export function OnboardingMealPicksScreen({ navigation }: Props) {
  useOnboardingScreenViewed("meal-picks");
  const { palette, radii, spacing } = useHungryTheme();
  const mealTimes = useOnboardingAnswersStore((state) => state.mealTimes);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const hasSkippedTasteQuiz = useSessionStore((state) => state.hasSkippedTasteQuiz);
  const preview = previewMeal(mealTimes) ?? {
    meal: "lunch" as const,
    time: DEFAULT_MEAL_TIME.lunch,
  };
  const pushTime = pushTimeFor(preview.time);
  const mealName = MEAL_LABELS[preview.meal].toLowerCase();

  // A signed-in user (or Developer Tools replay) finishes here; a guest goes to OnboardingAuth.
  const finish = () => {
    if (!isAuthenticated) {
      navigation.navigate(nextOnboardingRoute("OnboardingMealPicks", true));
      return;
    }
    const session = useSessionStore.getState();
    const alreadyCompleted = session.hasCompletedOnboarding;
    session.setOnboardingReplayActive(false);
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
          <AppText variant="bodyBold" style={{ marginBottom: spacing[1], textAlign: "center" }}>
            {`Never wonder what to eat for ${mealName}.`}
          </AppText>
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

      <View
        style={{
          flex: 1,
          gap: spacing[3],
          justifyContent: "space-between",
        }}
      >
        {/* Claude Duet-style framed iPhone lock screen notification mockup */}
        <View
          style={{
            backgroundColor: palette.bgSoft,
            borderColor: palette.border,
            borderRadius: radii.xl,
            borderWidth: 1.5,
            flex: 1,
            gap: spacing[2.5],
            justifyContent: "space-between",
            padding: spacing[4],
          }}
        >
          <View style={{ alignItems: "center", gap: spacing[1] }}>
            <View
              style={{
                backgroundColor: palette.navy,
                borderRadius: radii.pill,
                height: 16,
                width: 72,
              }}
            />
            <AppText variant="h1" style={{ fontVariant: ["tabular-nums"], marginTop: spacing[1] }}>
              {formatMealTime(pushTime)}
            </AppText>
            <AppText variant="micro" tone="muted">
              Today · Lunch &amp; dinner nudge
            </AppText>
          </View>

          <View style={{ gap: spacing[2] }}>
            <View
              accessible
              accessibilityLabel={`Example notification at ${formatMealTime(pushTime)}: ${mealName} idea, a dish picked for you`}
              style={{
                alignItems: "center",
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderRadius: radii.xl,
                borderWidth: 1,
                flexDirection: "row",
                gap: spacing[3],
                padding: spacing[3],
                boxShadow: "0px 10px 24px rgba(15, 23, 42, 0.08)",
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: palette.orange,
                  borderRadius: radii.md,
                  height: 44,
                  justifyContent: "center",
                  width: 44,
                }}
              >
                <AppSymbol name="bell" fallback={Bell} size={22} color={palette.surface} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <AppText variant="bodyBold">{`Hungry · ${formatMealTime(pushTime)}`}</AppText>
                  <AppText variant="micro" tone="muted">
                    now
                  </AppText>
                </View>
                <AppText variant="bodySmall" tone="secondary">
                  {`A dish for ${mealName}, picked for your taste.`}
                </AppText>
              </View>
              <AccessibleImage
                source={tasteSliderFoodImage("spice-chicken-rice")}
                decorative
                style={{ borderRadius: radii.md, height: 40, width: 40 }}
                contentFit="cover"
              />
            </View>

            {/* Ghosted stacked depth cards (Duet lock-screen style) */}
            <View
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderRadius: radii.lg,
                borderWidth: 1,
                height: 36,
                marginHorizontal: spacing[2],
                opacity: 0.65,
              }}
            />
            <View
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderRadius: radii.lg,
                borderWidth: 1,
                height: 28,
                marginHorizontal: spacing[4],
                opacity: 0.35,
              }}
            />
          </View>
        </View>

        <AppText variant="bodySmall" tone="secondary" style={{ textAlign: "center" }}>
          Your phone asks once you have saved your first dish. Only on days you have not opened
          Hungry yet, and off any time in Settings.
        </AppText>
      </View>
    </OnboardingFrame>
  );
}
