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
export function FlowProgressBar({ screen }: { screen: OnboardingFlowScreen }) {
  const { palette, radii } = useHungryTheme();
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

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Screen ${current} of ${total}`}
      accessibilityValue={{ min: 1, max: total, now: current }}
      style={{
        backgroundColor: palette.border,
        borderRadius: radii.pill,
        height: 4,
        overflow: "hidden",
      }}
    >
      <Animated.View
        style={[
          {
            backgroundColor: palette.orange,
            borderRadius: radii.pill,
            height: 4,
            width: "100%",
            transformOrigin: "left",
          },
          fillStyle,
        ]}
      />
    </View>
  );
}
