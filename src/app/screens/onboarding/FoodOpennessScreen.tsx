import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingOptionRow } from "@/components/onboarding/OnboardingOptionRow";
import { type AppSymbolName, AppText, Button, CircularGlassButton } from "@/components/ui";
import { FOOD_OPENNESS_OPTIONS } from "@/constants/taste";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { DEFAULT_FOOD_OPENNESS, resolveFoodOpenness } from "@/lib/ai/exploration";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { SPRING_DEFAULT, SPRING_SNAPPY } from "@/lib/motion/presets";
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

type MixSlot = "Favourite" | "Similar" | "New gem";

const OPENNESS_RATIOS: Record<
  FoodOpenness,
  {
    fav: number;
    similar: number;
    fresh: number;
    caption: string;
    slots: readonly [MixSlot, MixSlot, MixSlot];
  }
> = {
  favourites: {
    fav: 75,
    similar: 20,
    fresh: 5,
    caption: "Comfort first — mostly dishes and stalls you already love.",
    slots: ["Favourite", "Favourite", "Similar"],
  },
  mix: {
    fav: 45,
    similar: 35,
    fresh: 20,
    caption: "Balanced — familiar anchors alongside fresh finds.",
    slots: ["Favourite", "Similar", "New gem"],
  },
  adventurous: {
    fav: 15,
    similar: 35,
    fresh: 50,
    caption: "Explorer mode — half your picks introduce new stalls and dishes.",
    slots: ["Similar", "New gem", "New gem"],
  },
};

/** "How open are you to trying new food?" Sets the familiar-versus-new mix of recommendations. */
export function FoodOpennessScreen({ navigation, route }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const isSettings = route.params?.mode === "settings";
  const tasteProfile = useProfileStore((state) => state.profile.tasteProfile);
  const setFoodOpenness = useProfileStore((state) => state.setFoodOpenness);
  const showToast = useUIStore((state) => state.showToast);
  const [initialSelection] = useState<FoodOpenness>(() =>
    tasteProfile?.foodOpenness ? resolveFoodOpenness(tasteProfile) : DEFAULT_FOOD_OPENNESS,
  );
  const [selected, setSelected] = useState<FoodOpenness>(initialSelection);

  const ratio = OPENNESS_RATIOS[selected];
  const favPct = useSharedValue(ratio.fav);
  const similarPct = useSharedValue(ratio.similar);
  const freshPct = useSharedValue(ratio.fresh);
  const previewShiftY = useSharedValue(0);
  const previewOpacity = useSharedValue(1);

  useEffect(() => {
    if (!isSettings) trackOnboardingStepViewed("openness");
  }, [isSettings]);

  useEffect(() => {
    if (reduceMotion) {
      favPct.value = ratio.fav;
      similarPct.value = ratio.similar;
      freshPct.value = ratio.fresh;
      previewShiftY.value = 0;
      previewOpacity.value = 1;
      return;
    }
    favPct.value = withSpring(ratio.fav, SPRING_DEFAULT);
    similarPct.value = withSpring(ratio.similar, SPRING_DEFAULT);
    freshPct.value = withSpring(ratio.fresh, SPRING_DEFAULT);
    previewShiftY.value = 4;
    previewOpacity.value = 0.55;
    previewShiftY.value = withSpring(0, SPRING_SNAPPY);
    previewOpacity.value = withSpring(1, SPRING_SNAPPY);
  }, [
    favPct,
    freshPct,
    previewOpacity,
    previewShiftY,
    ratio.fav,
    ratio.fresh,
    ratio.similar,
    reduceMotion,
    similarPct,
  ]);

  const favBarStyle = useAnimatedStyle(() => ({ width: `${favPct.value}%` }));
  const similarBarStyle = useAnimatedStyle(() => ({ width: `${similarPct.value}%` }));
  const freshBarStyle = useAnimatedStyle(() => ({ width: `${freshPct.value}%` }));
  const previewContentStyle = useAnimatedStyle(() => ({
    opacity: previewOpacity.value,
    transform: [{ translateY: previewShiftY.value }],
  }));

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

  const slotTone = (slot: MixSlot) => {
    if (slot === "Favourite") return { bg: palette.navy, fg: palette.white };
    if (slot === "Similar") return { bg: palette.orangeLight, fg: palette.orangeText };
    return { bg: palette.successSoft, fg: palette.successText };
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
              height: 12,
              overflow: "hidden",
              width: "100%",
            }}
          >
            <Animated.View
              style={[{ backgroundColor: palette.navy, height: "100%" }, favBarStyle]}
            />
            <Animated.View
              style={[{ backgroundColor: palette.orange, height: "100%" }, similarBarStyle]}
            />
            <Animated.View
              style={[{ backgroundColor: palette.teal, height: "100%" }, freshBarStyle]}
            />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <AppText variant="micro" tone="secondary">
              {`Favourites ${ratio.fav}%`}
            </AppText>
            <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
              {`Similar ${ratio.similar}%`}
            </AppText>
            <AppText variant="micro" style={{ color: palette.teal, fontWeight: "700" }}>
              {`New ${ratio.fresh}%`}
            </AppText>
          </View>

          <Animated.View style={[{ gap: spacing[2] }, previewContentStyle]}>
            <View style={{ flexDirection: "row", gap: spacing[1.5] }}>
              {ratio.slots.map((slot, index) => {
                const tone = slotTone(slot);
                return (
                  <View
                    key={`${slot}-${index}`}
                    style={{
                      alignItems: "center",
                      backgroundColor: tone.bg,
                      borderRadius: radii.md,
                      flex: 1,
                      paddingVertical: spacing[1.5],
                    }}
                  >
                    <AppText variant="micro" style={{ color: tone.fg, fontWeight: "700" }}>
                      {slot}
                    </AppText>
                  </View>
                );
              })}
            </View>
            <AppText variant="micro" tone="secondary">
              {ratio.caption}
            </AppText>
          </Animated.View>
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
