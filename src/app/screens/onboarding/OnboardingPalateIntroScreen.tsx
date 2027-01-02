import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { View, useWindowDimensions } from "react-native";

import { HeatBar } from "@/components/onboarding/HeatBar";
import { Landing } from "@/components/onboarding/Landing";
import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { Plate } from "@/components/onboarding/Plate";
import { AppText, Button } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import {
  LAKSA_STANDARD,
  SENSITIVE_DINER,
  TOLERANT_DINER,
  laksaFeltBy,
} from "@/features/onboarding/palateInsight";
import { tapHaptic } from "@/lib/haptics";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingPalateIntro">;

/** Show how the same dish can taste different to two people. */
export function OnboardingPalateIntroScreen({ navigation }: Props) {
  useOnboardingScreenViewed("palate-intro");
  const { height, width } = useWindowDimensions();
  return (
    <OnboardingFrame
      screen="palate-intro"
      onBack={() => navigation.goBack()}
      footer={
        <Button
          label="Continue"
          onPress={() => {
            tapHaptic();
            navigation.navigate(nextOnboardingRoute("OnboardingPalateIntro", true));
          }}
        />
      }
    >
      <MascotLine pose="thinking" lineId="palate-intro" text="Same laksa, two tongues." />
      <View style={{ alignItems: "center" }}>
        <Landing fromX={-width / 2} fromScale={0.8}>
          <Plate slug="laksa" size={Math.min(width * 0.68, height * 0.3)} />
        </Landing>
      </View>
      <AppText variant="body">
        This bowl is {LAKSA_STANDARD}/10 spicy. How hot it feels depends on who is eating.
      </AppText>
      <HeatBar name={SENSITIVE_DINER.name} felt={laksaFeltBy(SENSITIVE_DINER.level)} delay={350} />
      <HeatBar name={TOLERANT_DINER.name} felt={laksaFeltBy(TOLERANT_DINER.level)} delay={850} />
      <AppText variant="body" tone="secondary">
        Your picks help us learn what tastes right to you.
      </AppText>
    </OnboardingFrame>
  );
}
