import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Check } from "@/components/ui/appSymbolIcons";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Button,
  PressableScale,
  StaggeredEntrance,
} from "@/components/ui";
import {
  cravingArchetypesForDiet,
  type CravingArchetype,
} from "@/features/onboarding/cravingArchetypes";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { MIN_GRID_LIKES } from "@/features/onboarding/onboardingDeck";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { confirmHaptic, selectHaptic, tapHaptic } from "@/lib/haptics";
import { SPRING_SNAPPY } from "@/lib/motion/presets";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { OnboardingStackParamList } from "./OnboardingStack";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingDishGrid">;

const CARD_IMAGE_HEIGHT = 160;

/**
 * Screen 8: tap at least three Singapore dishes that look good. Uses bundled studio food images
 * (0 ms load, works for every dietary profile) to seed the 6-axis taste vector & PreferenceV3.
 */
export function OnboardingDishGridScreen({ navigation }: Props) {
  useOnboardingScreenViewed("dish-grid");
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const dietaryPreferences = useProfileStore((state) => state.profile.dietaryPreferences);
  const likedIds = useOnboardingAnswersStore((state) => state.likedDishIds);
  const toggleLikedDish = useOnboardingAnswersStore((state) => state.toggleLikedDish);
  const [heartCount, setHeartCount] = useState(0);

  const dishes = useMemo(() => cravingArchetypesForDiet(dietaryPreferences), [dietaryPreferences]);
  const likedHere = dishes.filter((dish) => likedIds.includes(dish.id)).length;
  // A strict diet can have fewer than three matches, so never block the user.
  const needed = Math.min(MIN_GRID_LIKES, dishes.length);
  const canContinue = likedHere >= needed;
  const pillScale = useSharedValue(1);
  useEffect(() => {
    if (reduceMotion) return;
    pillScale.value = 0.9;
    pillScale.value = withSpring(1, SPRING_SNAPPY);
  }, [likedHere, pillScale, reduceMotion]);
  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pillScale.value }],
  }));

  const toggle = (dish: CravingArchetype) => {
    const adding = !likedIds.includes(dish.id);
    if (adding && likedHere + 1 === needed) confirmHaptic();
    else selectHaptic();
    toggleLikedDish(dish.id);
    if (adding) setHeartCount((count) => count + 1);
  };
  const next = () => navigation.navigate(nextOnboardingRoute("OnboardingDishGrid", true));
  const selectedBorderColor = colorScheme === "dark" ? palette.orange : palette.navy;

  return (
    <OnboardingFrame
      screen="dish-grid"
      onBack={() => navigation.goBack()}
      footer={
        <>
          <Button
            label="Continue"
            disabled={!canContinue}
            onPress={() => {
              tapHaptic();
              next();
            }}
          />
          <Button label="Skip for now" variant="ghost" onPress={next} />
        </>
      }
    >
      <MascotLine
        small
        pose="clipboard"
        lineId="dish-grid"
        reactionKey={heartCount}
        text="Tap the dishes that make you hungry."
      />
      {needed > 0 ? (
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <AppText variant="bodySmall" tone="secondary" accessibilityLiveRegion="polite">
            {likedHere >= needed ? "Nice picks." : `Pick ${needed - likedHere} more.`}
          </AppText>
          <Animated.View
            style={[
              {
                backgroundColor: likedHere >= needed ? palette.successSoft : palette.orangeLight,
                borderRadius: radii.pill,
                paddingHorizontal: spacing[2.5],
                paddingVertical: 3,
              },
              pillStyle,
            ]}
          >
            <AppText
              variant="micro"
              style={{
                color: likedHere >= needed ? palette.successText : palette.orangeText,
                fontWeight: "700",
              }}
            >
              {`${Math.min(likedHere, needed)}/${needed} picked`}
            </AppText>
          </Animated.View>
        </View>
      ) : null}

      {dishes.length === 0 ? (
        <AppText variant="bodySmall" tone="secondary">
          No matching food styles for this combination yet. You can skip and still get picks on
          Home.
        </AppText>
      ) : null}

      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: spacing[3],
          justifyContent: "space-between",
        }}
      >
        {dishes.map((dish, index) => {
          const liked = likedIds.includes(dish.id);
          return (
            <StaggeredEntrance key={dish.id} index={index} style={{ width: "48%" }}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`${dish.name}${liked ? ", liked" : ""}`}
                accessibilityHint={liked ? "Double tap to remove your like" : "Double tap to like"}
                accessibilityState={{ selected: liked }}
                onPress={() => toggle(dish)}
                style={{
                  backgroundColor: palette.surface,
                  borderColor: liked ? selectedBorderColor : palette.border,
                  borderRadius: radii.lg,
                  borderWidth: liked ? 2.5 : 1,
                  overflow: "hidden",
                  width: "100%",
                }}
              >
                <AccessibleImage
                  decorative
                  source={dish.imageSource}
                  contentFit="cover"
                  style={{ height: CARD_IMAGE_HEIGHT, width: "100%" }}
                />
                <View
                  style={{
                    backgroundColor: palette.bgSoft,
                    gap: 2,
                    minHeight: 68,
                    justifyContent: "center",
                    paddingHorizontal: spacing[3],
                    paddingVertical: spacing[2],
                  }}
                >
                  <AppText variant="bodyBold" numberOfLines={2}>
                    {dish.name}
                  </AppText>
                  <AppText variant="micro" tone="secondary" numberOfLines={1}>
                    {dish.subtitle}
                  </AppText>
                </View>
                <View
                  pointerEvents="none"
                  style={{
                    alignItems: "center",
                    backgroundColor: liked ? selectedBorderColor : palette.surface,
                    borderColor: liked ? selectedBorderColor : palette.border,
                    borderRadius: radii.pill,
                    borderWidth: 1,
                    height: 30,
                    justifyContent: "center",
                    position: "absolute",
                    right: spacing[2],
                    top: spacing[2],
                    width: 30,
                  }}
                >
                  {liked ? (
                    <AppSymbol name="checkmark" fallback={Check} size={15} color={palette.white} />
                  ) : (
                    <AppSymbol name="save" size={15} color={palette.textSecondary} />
                  )}
                </View>
              </PressableScale>
            </StaggeredEntrance>
          );
        })}
      </View>
    </OnboardingFrame>
  );
}
