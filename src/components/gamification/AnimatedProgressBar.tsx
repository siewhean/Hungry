import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { EASE_OUT } from "@/lib/motion/uiMotion";
import { useHungryTheme } from "@/theme";

/**
 * Maps a mathematical [0, 1] progress fraction onto a Duolingo-style visual fill fraction.
 * When `minStarter > 0` (default `0.08`), 0% renders a visible rounded starter segment so no bar
 * starts flat empty, while any subsequent progress still scales linearly to 100%.
 */
export function visualProgressFraction(fraction: number, minStarter = 0.08): number {
  const clamped = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
  const starter = Number.isFinite(minStarter) ? Math.max(0, Math.min(0.5, minStarter)) : 0;
  if (starter <= 0) return clamped;
  return starter + (1 - starter) * clamped;
}

interface AnimatedProgressBarProps {
  fraction: number;
  fillColor: string;
  trackColor: string;
  height?: number;
  minStarterFraction?: number;
  delay?: number;
  reduceMotion?: boolean;
  showGloss?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export function AnimatedProgressBar({
  fraction,
  fillColor,
  trackColor,
  height = 8,
  minStarterFraction = 0.08,
  delay = 0,
  reduceMotion = false,
  showGloss = true,
  accessibilityLabel,
  testID,
}: AnimatedProgressBarProps) {
  const { radii } = useHungryTheme();
  const prefersReducedMotion = useReduceMotion();
  const shouldReduceMotion = reduceMotion || prefersReducedMotion;
  const target = visualProgressFraction(fraction, minStarterFraction);
  const initialStart = minStarterFraction > 0 ? Math.min(target, minStarterFraction) : 0;
  const fill = useSharedValue(shouldReduceMotion ? target : initialStart);

  useEffect(() => {
    if (shouldReduceMotion) {
      cancelAnimation(fill);
      fill.set(target);
      return;
    }
    fill.set(initialStart);
    fill.set(
      withDelay(
        delay,
        withTiming(target, {
          duration: 420,
          easing: EASE_OUT,
        }),
      ),
    );
    return () => {
      cancelAnimation(fill);
    };
  }, [delay, fill, initialStart, shouldReduceMotion, target]);

  const fillAnimatedStyle = useAnimatedStyle(() => ({
    width: `${Math.max(0, Math.min(1, fill.get())) * 100}%`,
  }));

  const glossHeight = Math.max(2, Math.round(height * 0.3));

  return (
    <View
      testID={testID}
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{
        min: 0,
        max: 100,
        now: Math.round((Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0) * 100),
      }}
      style={{
        backgroundColor: trackColor,
        borderRadius: radii.pill,
        height,
        overflow: "hidden",
      }}
    >
      <Animated.View
        style={[
          {
            backgroundColor: fillColor,
            borderRadius: radii.pill,
            height: "100%",
            overflow: "hidden",
          },
          fillAnimatedStyle,
        ]}
      >
        {showGloss ? (
          <View
            pointerEvents="none"
            style={{
              backgroundColor: "rgba(255, 255, 255, 0.28)",
              borderRadius: radii.pill,
              height: glossHeight,
              marginHorizontal: 3,
              marginTop: 1.5,
            }}
          />
        ) : null}
      </Animated.View>
    </View>
  );
}
