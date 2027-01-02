import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Mascot } from "@/components/onboarding/Mascot";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { TypingText } from "@/components/onboarding/TypingText";
import { Button, Input } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { MASCOT_NAME } from "@/features/onboarding/mascot";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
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

/** Bao answers once the typing pauses, not on every letter. */
const GREET_AFTER_MS = 600;

/** Screen 2: what should the mascot call you. The name is carried into the account step. */
export function OnboardingNameScreen({ navigation }: Props) {
  const [name, setName] = useState(() => useOnboardingAnswersStore.getState().displayName);
  const trimmed = cleanOnboardingName(name);
  // The name Bao has said back; empty while the question still stands.
  const [greeted, setGreeted] = useState(trimmed);
  const { palette, radii, spacing } = useHungryTheme();

  useEffect(() => {
    if (trimmed === greeted) return;
    if (!trimmed) {
      setGreeted("");
      return;
    }
    const timer = setTimeout(() => {
      setGreeted(trimmed);
      if (!greeted) confirmHaptic();
    }, GREET_AFTER_MS);
    return () => clearTimeout(timer);
  }, [greeted, trimmed]);

  useOnboardingScreenViewed("name");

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
      <View style={{ alignItems: "center", gap: spacing[2] }}>
        <View
          style={{
            backgroundColor: palette.orangeLight,
            borderRadius: radii.lg,
            paddingHorizontal: spacing[4],
            paddingVertical: spacing[3],
          }}
        >
          <TypingText
            variant="displaySm"
            lineId={greeted ? "name-greeting" : "name"}
            text={
              greeted
                ? `Nice to meet you, ${greeted}.`
                : `Hi, I'm ${MASCOT_NAME}. What should I call you?`
            }
          />
          <View
            style={{
              alignSelf: "center",
              backgroundColor: palette.orangeLight,
              bottom: -7,
              height: 16,
              position: "absolute",
              transform: [{ rotate: "45deg" }],
              width: 16,
            }}
          />
        </View>
        <Mascot pose="wave" size={132} />
      </View>
      <Input
        label="Your name"
        value={name}
        onChangeText={setName}
        placeholder="First name"
        autoComplete="name"
        textContentType="givenName"
        autoCapitalize="words"
        autoCorrect={false}
        maxLength={MAX_ONBOARDING_NAME_LENGTH}
        returnKeyType="done"
        onSubmitEditing={next}
        accessibilityHint="Used to greet you and to fill in your account"
      />
    </OnboardingFrame>
  );
}
