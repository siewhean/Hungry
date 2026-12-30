import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import {
  flowPosition,
  flowProgressFraction,
  type OnboardingFlowScreen,
} from "@/features/onboarding/onboardingFlow";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { SPRING_SNAPPY } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

/** One bar for the whole first-run flow: animates fill smoothly on every screen. */
export function FlowProgressBar({
  screen,
  variant = "light",
}: {
  screen: OnboardingFlowScreen;
  variant?: "light" | "dark";
}) {
  const { colorScheme, palette, radii } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const { current, total } = flowPosition(screen);
  const fraction = flowProgressFraction(screen);
  const progress = useSharedValue(fraction);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = fraction;
      return;
    }
    progress.value = withSpring(fraction, SPRING_SNAPPY);
  }, [fraction, progress, reduceMotion]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.value }],
  }));

  const isDark = variant === "dark" || colorScheme === "dark";
  const trackColor = isDark ? palette.inverseSurfaceSubtle : palette.bgSoft;
  const fillColor = variant === "dark" ? palette.white : isDark ? palette.orange : palette.navy;

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Screen ${current} of ${total}`}
      accessibilityValue={{ min: 1, max: total, now: current }}
      style={{
        backgroundColor: trackColor,
        borderRadius: radii.pill,
        height: 6,
        overflow: "hidden",
      }}
    >
      <Animated.View
        style={[
          {
            backgroundColor: fillColor,
            borderRadius: radii.pill,
            height: 6,
            width: "100%",
            transformOrigin: "left",
          },
          fillStyle,
        ]}
      />
    </View>
  );
}
