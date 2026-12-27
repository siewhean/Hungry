import { useEffect, useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import Animated from "react-native-reanimated";
import type { NavigationProp } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "@/lib/haptics";

import { Mascot } from "@/components/onboarding/Mascot";
import { AppSymbol, AppText, Button, type AppSymbolName } from "@/components/ui";
import { getRootNavigation } from "@/app/navigation/getRootNavigation";
import { clearPendingDishSave } from "@/features/auth/pendingDishSave";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { AnalyticsConsentDialog } from "@/features/privacy/AnalyticsConsentDialog";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useRiseIn } from "@/lib/motion/uiMotion";
import { useConsentStore } from "@/store/useConsentStore";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { SORTED_SINGAPORE_AREAS } from "./singaporeAreas";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import { trackOnboardingStepViewed } from "./OnboardingProgress";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingWelcome">;

const VALUE_PROPS: { symbol: AppSymbolName; text: string }[] = [
  { symbol: "rankedByPeople", text: "Ranked by people who ate it" },
  { symbol: "nearYou", text: "Find the best hawker stalls near you" },
  { symbol: "yourTaste", text: "Personalised to your taste" },
];

export function WelcomeScreen({ navigation, route }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  // Login's "Look around first" opens this page on the area choice.
  const lookAround = route.params?.lookAround === true;
  const [choosingArea, setChoosingArea] = useState(lookAround);
  useEffect(() => {
    if (!lookAround) return;
    setChoosingArea(true);
    navigation.setParams({ lookAround: undefined });
  }, [lookAround, navigation]);
  const [areaId, setAreaId] = useState("jurong-west");
  const [budget, setBudget] = useState<number>();
  const insets = useSafeAreaInsets();
  const setReturningAccountIntent = useSessionStore((state) => state.setReturningAccountIntent);
  const { height: SCREEN_H } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);

  // One short rise of the whole block (the CTA is never animated, so it is usable at once).
  // Shown without motion under Reduce Motion.
  const entrance = useRiseIn(reduceMotion, { duration: 300, distance: 12 });

  useEffect(() => {
    trackOnboardingStepViewed("welcome");
  }, []);

  const [consentVisible, setConsentVisible] = useState(false);

  const goToLocation = () => {
    setReturningAccountIntent(false);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    navigation.navigate(nextOnboardingRoute("OnboardingWelcome"));
  };

  // The one-time analytics question comes before the first step; either answer continues.
  const handleStart = () => {
    if (useConsentStore.getState().analyticsAsked) {
      goToLocation();
      return;
    }
    setConsentVisible(true);
  };

  const handleExistingAccountSignIn = () => {
    // Onboarding is not marked done here: a relaunch returns to Login through this intent, and
    // the account decides after sign-in whether onboarding runs (an existing account goes Home,
    // a new one goes through it). A dish saved earlier as a guest is not attached to this account.
    clearPendingDishSave();
    setReturningAccountIntent(true);
    getRootNavigation(navigation).navigate("AuthStack", { screen: "Login" });
  };

  if (choosingArea) {
    const chooseArea = () => {
      const area = SORTED_SINGAPORE_AREAS.find(({ id }) => id === areaId);
      if (!area) return;
      useLocationStore.getState().setManualSelection(area.name, area.coordinate);
      useProfileStore.getState().setMaxDishBudget(budget, { surface: "onboarding" });
      const answers = useOnboardingAnswersStore.getState();
      if (!answers.usualAreaIds.includes(area.id)) answers.toggleUsualArea(area.id);
      useSessionStore.getState().startGuestBrowsing();
    };
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: palette.bg,
          paddingHorizontal: spacing[4],
          paddingTop: insets.top + spacing[4],
          paddingBottom: insets.bottom + spacing[4],
          gap: spacing[3],
        }}
      >
        <Button label="Back" variant="ghost" onPress={() => setChoosingArea(false)} />
        <AppText variant="h2" accessibilityRole="header">
          Where would you like to eat?
        </AppText>
        <ScrollView accessibilityRole="radiogroup">
          {SORTED_SINGAPORE_AREAS.map(({ id, name }) => (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityState={{ checked: id === areaId }}
              onPress={() => setAreaId(id)}
              style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[2] }}
            >
              <AppText tone={id === areaId ? "default" : "secondary"}>
                {id === areaId ? `✓ ${name}` : name}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>
        <AppText variant="bodyBold">Price per dish</AppText>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Price per dish"
          style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
        >
          {[
            { label: "Any price", value: undefined },
            { label: "Up to S$5", value: 5 },
          ].map(({ label, value }) => (
            <Pressable
              key={label}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: budget === value }}
              aria-checked={budget === value}
              onPress={() => setBudget(value)}
              style={{ minHeight: 44, paddingHorizontal: spacing[2], justifyContent: "center" }}
            >
              <AppText tone={budget === value ? "accent" : "secondary"}>
                {budget === value ? `✓ ${label}` : label}
              </AppText>
            </Pressable>
          ))}
        </View>
        <Button label="Continue" onPress={chooseArea} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      {/* The content scrolls (large text sizes); the Get started button stays pinned below it. */}
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 24,
          paddingBottom: 16,
          paddingHorizontal: 28,
        }}
      >
        <Animated.View style={entrance}>
          {/* Header Bao mascot + wordmark */}
          <View style={{ alignItems: "center", marginTop: SCREEN_H * 0.03 }}>
            <Mascot
              pose="wave"
              size={118}
              showAura
              testID="welcome-bao-mascot"
              accessibilityLabel="Bao, your Hungry guide"
            />
            <AppText variant="h3" style={{ letterSpacing: -0.2, marginTop: spacing[2] }}>
              Hungry
            </AppText>
            <AppText variant="bodySmall" tone="secondary" style={{ marginTop: spacing[1] }}>
              {"Singapore's dish-first food app"}
            </AppText>
          </View>

          {/* Headline */}
          <View style={{ marginTop: SCREEN_H * 0.06 }}>
            <AppText
              variant="display"
              accessibilityRole="header"
              style={{ marginBottom: spacing[2.5] }}
            >
              {"Find the dish.\nNot just the\nrestaurant."}
            </AppText>
          </View>

          {/* Value props */}
          <View style={{ marginTop: spacing[6], gap: spacing[3] }}>
            {VALUE_PROPS.map((item) => (
              <View
                key={item.text}
                style={{ flexDirection: "row", alignItems: "center", gap: spacing[3] }}
              >
                {/* Decorative symbol: screen readers read the text beside it only. */}
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: radii.md,
                    backgroundColor: palette.orangeLight,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <AppSymbol name={item.symbol} color={palette.orangeText} size={20} />
                </View>
                <AppText variant="bodyBold" style={{ flex: 1 }}>
                  {item.text}
                </AppText>
              </View>
            ))}
          </View>
        </Animated.View>
      </ScrollView>

      <AnalyticsConsentDialog
        visible={consentVisible}
        onAnswered={() => {
          setConsentVisible(false);
          goToLocation();
        }}
      />

      {/* CTA: visible and tappable immediately. */}
      <View style={{ paddingBottom: insets.bottom + 24, paddingHorizontal: 28, paddingTop: 16 }}>
        <Button label="Get started" onPress={handleStart} variant="primary" />
        {!isAuthenticated ? (
          <Button label="Look around first" variant="ghost" onPress={() => setChoosingArea(true)} />
        ) : null}
        {isAuthenticated ? null : (
          <Pressable
            onPress={handleExistingAccountSignIn}
            accessibilityRole="button"
            accessibilityLabel="Sign in to existing account"
            style={{ alignItems: "center", justifyContent: "center", marginTop: 8, minHeight: 44 }}
          >
            <AppText variant="bodySmall" tone="secondary">
              Already have an account?{" "}
              <AppText variant="bodySmall" style={{ color: palette.accentText, fontWeight: "700" }}>
                Sign in
              </AppText>
            </AppText>
          </Pressable>
        )}
      </View>
    </View>
  );
}
