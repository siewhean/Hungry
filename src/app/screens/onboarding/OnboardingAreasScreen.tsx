import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";

import { AreaChips } from "@/components/onboarding/AreaChips";
import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AppText, Button } from "@/components/ui";
import { flushOnboardingAnswers } from "@/features/onboarding/flushOnboardingAnswers";
import { tapHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { MAX_USUAL_AREAS, useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingAreas">;

/**
 * Settings > Usual areas: up to three areas the person eats around most. The first run asks for
 * them on the meal times page, beside the notification that uses them.
 */
export function OnboardingAreasScreen({ navigation }: Props) {
  const savedAreaIds = useOnboardingAnswersStore((state) => state.usualAreaIds);
  const toggleUsualArea = useOnboardingAnswersStore((state) => state.toggleUsualArea);
  // Nothing changes until Save is pressed.
  const [draftAreaIds, setDraftAreaIds] = useState(savedAreaIds);

  const save = () => {
    tapHaptic();
    // Removed areas go first, so there is room for the new ones.
    savedAreaIds.filter((id) => !draftAreaIds.includes(id)).forEach(toggleUsualArea);
    draftAreaIds.filter((id) => !savedAreaIds.includes(id)).forEach(toggleUsualArea);
    const userId = useSessionStore.getState().authenticatedUserId;
    if (userId) {
      void flushOnboardingAnswers(userId).catch((error) => {
        reportError(error, { screen: "onboarding_areas", action: "flush_onboarding_answers" });
      });
    }
    useUIStore.getState().showToast({ message: "Usual areas updated.", tone: "success" });
    navigation.goBack();
  };

  return (
    <OnboardingFrame
      onBack={() => navigation.goBack()}
      footer={<Button label="Save" onPress={save} />}
    >
      <MascotLine pose="clipboard" lineId="areas" text="Which areas do you eat around most?" />
      <AppText variant="bodySmall" tone="secondary">
        Pick up to {MAX_USUAL_AREAS}. Lunch and dinner picks come from stalls near these, and Home
        starts from the first one when location is off.
      </AppText>
      <AreaChips
        selected={draftAreaIds}
        onToggle={({ id }) => {
          if (draftAreaIds.includes(id)) setDraftAreaIds(draftAreaIds.filter((x) => x !== id));
          else if (draftAreaIds.length >= MAX_USUAL_AREAS) return false;
          else setDraftAreaIds([...draftAreaIds, id]);
          return true;
        }}
      />
    </OnboardingFrame>
  );
}
