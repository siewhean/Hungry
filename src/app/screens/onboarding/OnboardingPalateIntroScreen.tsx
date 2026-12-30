import { NativeStackScreenProps } from "@react-navigation/native-stack";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { PalateDuetStage } from "@/components/onboarding/PalateDuetStage";
import { AppText, Button } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { LAKSA_STANDARD } from "@/features/onboarding/palateInsight";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { tapHaptic } from "@/lib/haptics";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingPalateIntro">;

/** Show how the same dish can taste different to two people. */
export function OnboardingPalateIntroScreen({ navigation }: Props) {
  useOnboardingScreenViewed("palate-intro");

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
      <MascotLine small pose="thinking" lineId="palate-intro" text="Same laksa, two tongues." />
      <AppText variant="bodySmall" tone="secondary">
        A laksa is {LAKSA_STANDARD}/10 spicy for everyone. How it feels depends on the person.
      </AppText>

      <PalateDuetStage />
    </OnboardingFrame>
  );
}
