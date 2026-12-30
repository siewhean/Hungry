import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AppSymbol, AppText, Button, Input, type AppSymbolName } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { MASCOT_NAME } from "@/features/onboarding/mascot";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic, tapHaptic } from "@/lib/haptics";
import { SPRING_SNAPPY } from "@/lib/motion/presets";
import {
  cleanOnboardingName,
  MAX_ONBOARDING_NAME_LENGTH,
  useOnboardingAnswersStore,
} from "@/store/useOnboardingAnswersStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingName">;

const BENTO_FEATURES: {
  icon: AppSymbolName;
  title: string;
  subtitle: string;
}[] = [
  { icon: "nearMe", title: "Nearby picks", subtitle: "Walkable hawker gems" },
  { icon: "mealIdeas", title: "Meal rhythm", subtitle: "Timed to when you eat" },
  { icon: "flavourProfile", title: "Flavour match", subtitle: "6-axis taste profile" },
  { icon: "mealBudget", title: "Dish budget", subtitle: "Stays in your price cap" },
];

/** Screen 2: what should the mascot call you. The name is carried into the account step. */
export function OnboardingNameScreen({ navigation }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const [name, setName] = useState(() => useOnboardingAnswersStore.getState().displayName);
  const trimmed = cleanOnboardingName(name);
  const hasName = trimmed.length > 0;
  const prevHasNameRef = useRef(hasName);
  const badgeScale = useSharedValue(1);

  useOnboardingScreenViewed("name");

  useEffect(() => {
    if (hasName && !prevHasNameRef.current) {
      selectHaptic();
      if (!reduceMotion) {
        badgeScale.value = 0.92;
        badgeScale.value = withSpring(1, SPRING_SNAPPY);
      }
    }
    prevHasNameRef.current = hasName;
  }, [badgeScale, hasName, reduceMotion]);

  const badgeStyle = useAnimatedStyle(() => ({
    transform: [{ scale: badgeScale.value }],
  }));

  const next = () => {
    if (!trimmed) return;
    tapHaptic();
    useOnboardingAnswersStore.getState().setDisplayName(trimmed);
    if (!useSessionStore.getState().isAuthenticated) {
      useProfileStore.setState((state) => ({
        profile: { ...state.profile, displayName: trimmed },
      }));
    }
    navigation.navigate(nextOnboardingRoute("OnboardingName", true));
  };

  return (
    <OnboardingFrame
      screen="name"
      onBack={() => navigation.goBack()}
      footer={<Button label="Continue" disabled={!trimmed} onPress={next} />}
    >
      <MascotLine
        pose="wave"
        lineId="name"
        text={`Hi, I'm ${MASCOT_NAME}. What should I call you?`}
      />
      <Input
        accessibilityLabel="Your name"
        value={name}
        onChangeText={setName}
        placeholder="Your name"
        autoComplete="name"
        textContentType="givenName"
        autoCapitalize="words"
        autoCorrect={false}
        maxLength={MAX_ONBOARDING_NAME_LENGTH}
        returnKeyType="done"
        onSubmitEditing={next}
        accessibilityHint="Used to greet you and to fill in your account"
        fieldStyle={{
          backgroundColor: palette.bgSoft,
          borderColor: "transparent",
          borderRadius: radii.lg,
          minHeight: 56,
        }}
      />

      <View
        style={{
          backgroundColor: palette.bgSoft,
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: 1,
          flex: 1,
          gap: spacing[3],
          justifyContent: "space-between",
          padding: spacing[4],
        }}
      >
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "space-between",
            gap: spacing[2],
          }}
        >
          <View style={{ flex: 1 }}>
            <AppText variant="micro" tone="muted">
              PERSONALISING HUNGRY FOR
            </AppText>
            <AppText variant="h3" numberOfLines={1}>
              {trimmed ? `${trimmed}'s palate` : "Your palate"}
            </AppText>
          </View>
          <Animated.View
            style={[
              {
                backgroundColor: trimmed ? palette.successSoft : palette.orangeLight,
                borderRadius: radii.pill,
                paddingHorizontal: spacing[2.5],
                paddingVertical: spacing[1],
              },
              badgeStyle,
            ]}
          >
            <AppText
              variant="micro"
              style={{
                color: trimmed ? palette.successText : palette.orangeText,
                fontWeight: "700",
              }}
            >
              {trimmed ? "Ready" : "Step 1 of 13"}
            </AppText>
          </Animated.View>
        </View>

        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: spacing[2.5],
            justifyContent: "space-between",
          }}
        >
          {BENTO_FEATURES.map((item) => (
            <View
              key={item.title}
              style={{
                backgroundColor: palette.surface,
                borderColor: trimmed ? palette.orange : palette.border,
                borderRadius: radii.lg,
                borderWidth: 1,
                gap: spacing[1.5],
                padding: spacing[3],
                width: "48%",
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: trimmed ? palette.orangeLight : palette.bgSoft,
                  borderRadius: radii.md,
                  height: 32,
                  justifyContent: "center",
                  width: 32,
                }}
              >
                <AppSymbol
                  name={item.icon}
                  size={16}
                  color={trimmed ? palette.orangeText : palette.textSecondary}
                />
              </View>
              <AppText variant="bodyBold" numberOfLines={1}>
                {item.title}
              </AppText>
              <AppText variant="micro" tone="secondary" numberOfLines={2}>
                {item.subtitle}
              </AppText>
            </View>
          ))}
        </View>

        <AppText variant="micro" tone="secondary" style={{ textAlign: "center" }}>
          Takes about a minute. Everything can be adjusted later in Settings.
        </AppText>
      </View>
    </OnboardingFrame>
  );
}
