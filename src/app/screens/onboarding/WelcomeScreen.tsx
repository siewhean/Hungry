import { useEffect, useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import Animated from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import type { NavigationProp } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "@/lib/haptics";

import { Mascot } from "@/components/onboarding/Mascot";
import { TypingText } from "@/components/onboarding/TypingText";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Badge,
  Button,
  type AppSymbolName,
} from "@/components/ui";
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
import { ONBOARDING_FOOD_IMAGES } from "./onboardingFoodImages";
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

const PREVIEW_DISHES = [
  {
    name: "Hainanese Chicken Rice",
    tags: "Fragrant · Savoury",
    price: "S$5.50",
    image: ONBOARDING_FOOD_IMAGES.chickenRice,
  },
  {
    name: "Katong Laksa",
    tags: "Creamy · Spicy",
    price: "S$6.00",
    image: ONBOARDING_FOOD_IMAGES.laksa,
  },
  {
    name: "Nasi Lemak",
    tags: "Coconut · Sambal",
    price: "S$5.00",
    image: ONBOARDING_FOOD_IMAGES.nasiLemak,
  },
] as const;

export function WelcomeScreen({ navigation, route }: Props) {
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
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
  const [previewIndex, setPreviewIndex] = useState(0);
  const insets = useSafeAreaInsets();
  const setReturningAccountIntent = useSessionStore((state) => state.setReturningAccountIntent);
  const { width: SCREEN_W } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);

  // One short rise of the whole block (the CTA is never animated, so it is usable at once).
  const entrance = useRiseIn(reduceMotion, { duration: 300, distance: 12 });

  useEffect(() => {
    trackOnboardingStepViewed("welcome");
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const timer = setInterval(() => {
      setPreviewIndex((current) => (current + 1) % PREVIEW_DISHES.length);
    }, 3200);
    return () => clearInterval(timer);
  }, [reduceMotion]);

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

  const activeDish = PREVIEW_DISHES[previewIndex]!;
  const phoneWidth = Math.min(252, Math.max(200, Math.round(SCREEN_W * 0.62)));
  const previewImageHeight = Math.round(phoneWidth * 0.68);
  const gradientColors =
    colorScheme === "dark"
      ? ([palette.navy, palette.bgSoft, palette.bg] as const)
      : ([palette.orangeLight, palette.amberLight, palette.bg] as const);

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <LinearGradient
        colors={gradientColors}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          alignItems: "center",
          flexGrow: 1,
          justifyContent: "space-between",
          paddingTop: insets.top + spacing[4],
          paddingBottom: spacing[4],
          paddingHorizontal: spacing[6],
        }}
      >
        <Animated.View style={[{ alignItems: "center", width: "100%" }, entrance]}>
          {/* Top wordmark + Bao */}
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
            <Mascot
              pose="wave"
              size={38}
              testID="welcome-bao-mascot"
              accessibilityLabel="Bao, your Hungry guide"
            />
            <AppText variant="h2" style={{ letterSpacing: -0.4 }}>
              Hungry
            </AppText>
          </View>

          {/* Animated phone preview */}
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: radii.xl + 6,
              borderWidth: 5,
              marginTop: spacing[5],
              overflow: "hidden",
              width: phoneWidth,
              boxShadow: "0px 14px 32px rgba(15, 23, 42, 0.14)",
            }}
          >
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[2],
              }}
            >
              <AppText variant="micro" tone="secondary">
                Picked for you
              </AppText>
              <Badge label="Near you" tone="orange" />
            </View>
            <AccessibleImage
              decorative
              source={activeDish.image}
              contentFit="cover"
              style={{ height: previewImageHeight, width: phoneWidth - 10 }}
            />
            <View style={{ gap: spacing[0.5], padding: spacing[3] }}>
              <AppText variant="bodyBold" numberOfLines={1}>
                {activeDish.name}
              </AppText>
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <AppText variant="micro" tone="secondary" numberOfLines={1}>
                  {activeDish.tags}
                </AppText>
                <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
                  {activeDish.price}
                </AppText>
              </View>
            </View>
          </View>

          {/* Headline + compact symbol value props */}
          <View
            style={{ alignItems: "center", marginTop: spacing[4], gap: spacing[3], width: "100%" }}
          >
            <TypingText
              lineId="welcome"
              text={"Find the dish.\nNot just the\nrestaurant."}
              variant="display"
              style={{ textAlign: "center" }}
            />
            <View style={{ gap: spacing[2], width: "100%" }}>
              {VALUE_PROPS.map((item) => (
                <View
                  key={item.text}
                  style={{ flexDirection: "row", alignItems: "center", gap: spacing[2.5] }}
                >
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: radii.md,
                      backgroundColor: palette.orangeLight,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <AppSymbol name={item.symbol} color={palette.orangeText} size={17} />
                  </View>
                  <AppText variant="bodySmall" style={{ flex: 1, fontWeight: "700" }}>
                    {item.text}
                  </AppText>
                </View>
              ))}
            </View>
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
      <View
        style={{
          gap: spacing[1.5],
          paddingBottom: insets.bottom + spacing[5],
          paddingHorizontal: spacing[6],
          paddingTop: spacing[2],
        }}
      >
        <Button label="Get started" onPress={handleStart} variant="primary" />
        {!isAuthenticated ? (
          <Button label="Look around first" variant="ghost" onPress={() => setChoosingArea(true)} />
        ) : null}
        {isAuthenticated ? null : (
          <Pressable
            onPress={handleExistingAccountSignIn}
            accessibilityRole="button"
            accessibilityLabel="Sign in to existing account"
            style={{ alignItems: "center", justifyContent: "center", minHeight: 44 }}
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
