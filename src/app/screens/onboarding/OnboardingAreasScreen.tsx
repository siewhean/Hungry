import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { OnboardingOptionRow } from "@/components/onboarding/OnboardingOptionRow";
import { AppText, Button, Input } from "@/components/ui";
import { matchAreas } from "@/features/location/areaSearch";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { flushOnboardingAnswers } from "@/features/onboarding/flushOnboardingAnswers";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { tapHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { MAX_USUAL_AREAS, useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { SORTED_SINGAPORE_AREAS, type SingaporeArea } from "./singaporeAreas";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingAreas">;

/** The areas offered before the person types anything. */
const POPULAR_AREA_IDS = [
  "jurong-west",
  "boon-lay",
  "tampines",
  "jurong-east",
  "orchard",
  "central-area",
  "woodlands",
  "punggol",
  "bishan",
  "ang-mo-kio",
];

/**
 * Retired from first-run onboarding; opened from Settings ("Usual areas") to pick up to three
 * areas the person eats around most.
 */
export function OnboardingAreasScreen({ navigation, route }: Props) {
  useOnboardingScreenViewed("areas");
  const { palette, radii, spacing } = useHungryTheme();
  const isSettings = route.params?.mode === "settings";
  const savedAreaIds = useOnboardingAnswersStore((state) => state.usualAreaIds);
  // From Settings the screen has a Save button, so nothing changes until it is pressed.
  const [draftAreaIds, setDraftAreaIds] = useState(savedAreaIds);
  const selected = isSettings ? draftAreaIds : savedAreaIds;
  const toggleUsualArea = useOnboardingAnswersStore((state) => state.toggleUsualArea);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const areas = SORTED_SINGAPORE_AREAS;
  const byId = useMemo(() => new Map(areas.map((area) => [area.id, area])), [areas]);

  const popular = POPULAR_AREA_IDS.map((id) => byId.get(id)).filter((area): area is SingaporeArea =>
    Boolean(area),
  );
  const searching = query.trim().length > 0;
  const shown = searching ? matchAreas(query, areas) : popular;
  // An area picked earlier stays on screen even when it is not in the list being shown.
  const picked = selected
    .map((id) => byId.get(id))
    .filter(
      (area): area is SingaporeArea => Boolean(area) && !shown.some((s) => s.id === area!.id),
    );

  const toggle = (area: SingaporeArea) => {
    let accepted = true;
    if (!isSettings) accepted = toggleUsualArea(area.id);
    else if (selected.includes(area.id)) setDraftAreaIds(selected.filter((id) => id !== area.id));
    else if (selected.length >= MAX_USUAL_AREAS) accepted = false;
    else setDraftAreaIds([...selected, area.id]);
    setNotice(accepted ? null : `Pick up to ${MAX_USUAL_AREAS}. Tap one to swap it.`);
  };

  const handleContinue = () => {
    tapHaptic();
    const firstArea = selected.length > 0 ? byId.get(selected[0]!) : undefined;
    if (firstArea && !isSettings) {
      const location = useLocationStore.getState();
      if (getEffectiveLocation(location).isApproximate && !location.manualLocation) {
        location.setManualSelection(firstArea.name, firstArea.coordinate);
      }
    }
    if (isSettings) {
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
      return;
    }
    navigation.navigate(nextOnboardingRoute("OnboardingAreas", true));
  };

  return (
    <OnboardingFrame
      screen="areas"
      onBack={() => navigation.goBack()}
      footer={<Button label={isSettings ? "Save" : "Continue"} onPress={handleContinue} />}
    >
      <MascotLine pose="clipboard" lineId="areas" text="Which areas do you eat around most?" />
      <AppText variant="bodySmall" tone="secondary">
        Pick up to {MAX_USUAL_AREAS}. This helps when location is off, or you are at work.
      </AppText>
      <Input
        accessibilityLabel="Search an area"
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          setNotice(null);
        }}
        placeholder="Tampines, Jurong East..."
        autoCorrect={false}
        returnKeyType="search"
        fieldStyle={{
          backgroundColor: palette.bgSoft,
          borderColor: "transparent",
          borderRadius: radii.lg,
          minHeight: 52,
        }}
      />
      {notice ? (
        <AppText
          variant="bodySmall"
          style={{ color: palette.orangeText }}
          accessibilityLiveRegion="polite"
        >
          {notice}
        </AppText>
      ) : null}
      <View style={{ gap: spacing[2] }}>
        {[...picked, ...shown].map((area) => (
          <OnboardingOptionRow
            key={area.id}
            role="checkbox"
            label={area.name}
            accessibilityLabel={`Area ${area.name}`}
            selected={selected.includes(area.id)}
            onPress={() => toggle(area)}
          />
        ))}
      </View>
      {searching && shown.length === 0 ? (
        <AppText variant="bodySmall" tone="secondary">
          No area matches that. Try another word.
        </AppText>
      ) : null}
    </OnboardingFrame>
  );
}
