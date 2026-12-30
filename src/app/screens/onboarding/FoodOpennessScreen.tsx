import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingOptionRow } from "@/components/onboarding/OnboardingOptionRow";
import { type AppSymbolName, AppText, Button, CircularGlassButton } from "@/components/ui";
import { FOOD_OPENNESS_OPTIONS } from "@/constants/taste";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { DEFAULT_FOOD_OPENNESS, resolveFoodOpenness } from "@/lib/ai/exploration";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { FoodOpenness } from "@/types/domain";
import { OnboardingHeader } from "./OnboardingHeader";
import { OnboardingProgress, trackOnboardingStepViewed } from "./OnboardingProgress";
import type { OnboardingStackParamList } from "./OnboardingStack";
import {
  ONBOARDING_ACTIONS_BOTTOM_PADDING,
  ONBOARDING_ACTIONS_GAP,
  ONBOARDING_ACTIONS_HORIZONTAL_PADDING,
} from "./layoutConstants";

type Props = NativeStackScreenProps<OnboardingStackParamList, "FoodOpenness">;

const OPTION_ICONS: Record<FoodOpenness, AppSymbolName> = {
  favourites: "saved",
  mix: "shuffle",
  adventurous: "discover",
};

const OPENNESS_RATIOS: Record<
  FoodOpenness,
  { fav: number; similar: number; fresh: number; caption: string }
> = {
  favourites: {
    fav: 75,
    similar: 20,
    fresh: 5,
    caption: "Comfort first — mostly dishes and stalls you already love.",
  },
  mix: {
    fav: 45,
    similar: 35,
    fresh: 20,
    caption: "Balanced — familiar anchors alongside fresh finds.",
  },
  adventurous: {
    fav: 15,
    similar: 35,
    fresh: 50,
    caption: "Explorer mode — half your picks introduce new stalls and dishes.",
  },
};

/** "How open are you to trying new food?" Sets the familiar-versus-new mix of recommendations. */
export function FoodOpennessScreen({ navigation, route }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const isSettings = route.params?.mode === "settings";
  const tasteProfile = useProfileStore((state) => state.profile.tasteProfile);
  const setFoodOpenness = useProfileStore((state) => state.setFoodOpenness);
  const showToast = useUIStore((state) => state.showToast);
  const [initialSelection] = useState<FoodOpenness>(() =>
    tasteProfile?.foodOpenness ? resolveFoodOpenness(tasteProfile) : DEFAULT_FOOD_OPENNESS,
  );
  const [selected, setSelected] = useState<FoodOpenness>(initialSelection);

  useEffect(() => {
    if (!isSettings) trackOnboardingStepViewed("openness");
  }, [isSettings]);

  const finish = (openness: FoodOpenness) => {
    setFoodOpenness(openness, isSettings ? "settings" : "onboarding", {
      changedFromDefault: openness !== initialSelection,
    });
    if (isSettings) {
      showToast({ message: "Recommendations updated.", tone: "success" });
      navigation.goBack();
      return;
    }
    navigation.navigate(nextOnboardingRoute("FoodOpenness"));
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: palette.bg }}
      edges={["top", "left", "right", "bottom"]}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[2],
          minHeight: spacing[16],
          paddingHorizontal: spacing[4],
          paddingVertical: spacing[2],
        }}
      >
        <CircularGlassButton
          icon="back"
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
        />
        {isSettings ? null : (
          <View style={{ flex: 1 }}>
            <OnboardingProgress step="openness" />
          </View>
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          gap: spacing[4],
          paddingHorizontal: spacing[5],
          paddingBottom: spacing[6],
        }}
      >
        {isSettings ? (
          <OnboardingHeader
            title="How open are you to trying new food?"
            subtitle="We use this to balance dishes you know with new ones. You can change it in Settings."
          />
        ) : (
          <View style={{ gap: spacing[2] }}>
            <MascotLine
              small
              pose="clipboard"
              lineId="openness"
              text="How open are you to trying new food?"
            />
            <AppText variant="bodySmall" tone="secondary">
              We use this to balance dishes you know with new ones. You can change it in Settings.
            </AppText>
          </View>
        )}

        <View accessibilityRole="radiogroup" style={{ gap: spacing[2.5] }}>
          {FOOD_OPENNESS_OPTIONS.map((option) => (
            <OnboardingOptionRow
              key={option.value}
              role="radio"
              label={option.label}
              description={option.description}
              leadingIcon={OPTION_ICONS[option.value]}
              selected={option.value === selected}
              accessibilityLabel={option.label}
              accessibilityHint={option.description}
              onPress={() => setSelected(option.value)}
            />
          ))}
        </View>

        <View
          style={{
            backgroundColor: palette.bgSoft,
            borderColor: palette.border,
            borderRadius: radii.xl,
            borderWidth: 1,
            gap: spacing[2.5],
            marginTop: "auto",
            padding: spacing[4],
          }}
        >
          <AppText variant="micro" tone="muted">
            YOUR RECOMMENDATION MIX
          </AppText>
          <View
            style={{
              borderRadius: radii.pill,
              flexDirection: "row",
              gap: 3,
              height: 12,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                backgroundColor: palette.navy,
                flex: OPENNESS_RATIOS[selected].fav,
              }}
            />
            <View
              style={{
                backgroundColor: palette.orange,
                flex: OPENNESS_RATIOS[selected].similar,
              }}
            />
            <View
              style={{
                backgroundColor: palette.teal,
                flex: OPENNESS_RATIOS[selected].fresh,
              }}
            />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <AppText variant="micro" tone="secondary">
              {`Favourites ${OPENNESS_RATIOS[selected].fav}%`}
            </AppText>
            <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
              {`Similar ${OPENNESS_RATIOS[selected].similar}%`}
            </AppText>
            <AppText variant="micro" style={{ color: palette.teal, fontWeight: "700" }}>
              {`New ${OPENNESS_RATIOS[selected].fresh}%`}
            </AppText>
          </View>
          <AppText variant="micro" tone="secondary">
            {OPENNESS_RATIOS[selected].caption}
          </AppText>
        </View>
      </ScrollView>

      <View
        style={{
          gap: ONBOARDING_ACTIONS_GAP,
          paddingBottom: ONBOARDING_ACTIONS_BOTTOM_PADDING,
          paddingHorizontal: ONBOARDING_ACTIONS_HORIZONTAL_PADDING,
          paddingTop: spacing[3],
        }}
      >
        <Button label={isSettings ? "Save" : "Continue"} onPress={() => finish(selected)} />
      </View>
    </SafeAreaView>
  );
}
