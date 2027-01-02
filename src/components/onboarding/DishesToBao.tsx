import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { Mascot } from "@/components/onboarding/Mascot";
import { Plate } from "@/components/onboarding/Plate";
import { useReduceMotion } from "@/hooks/useReduceMotion";

const DISHES = ["nasi-lemak", "laksa", "ice-kacang", "satay", "duck-rice", "chendol"];
const FLIGHT_MS = 2400;
const PLATE = 64;

function FlyingDish({ slug, index, width }: { slug: string; index: number; width: number }) {
  const reduceMotion = useReduceMotion();
  // Under Reduce Motion the dishes rest along the same arc.
  const resting = (index + 0.5) / DISHES.length;
  const flight = useSharedValue(reduceMotion ? resting : 0);
  useEffect(() => {
    flight.set(
      reduceMotion
        ? resting
        : withDelay(
            (index * FLIGHT_MS) / DISHES.length,
            withRepeat(withTiming(1, { duration: FLIGHT_MS, easing: Easing.linear }), -1),
          ),
    );
  }, [flight, index, reduceMotion, resting]);
  const span = width / 2 - PLATE * 0.2;
  const style = useAnimatedStyle(() => {
    const t = flight.get();
    // Odd dishes come from the right, even ones from the left; all end in Bao's hands.
    const side = index % 2 === 0 ? -1 : 1;
    return {
      opacity: reduceMotion ? 1 : Math.min(1, t * 6) * Math.min(1, (1 - t) * 6),
      transform: [
        { translateX: side * span * (1 - t) },
        { translateY: -130 * Math.sin(Math.PI * t) * 0.8 + 20 },
        { scale: 1 - t * 0.55 },
        { rotate: `${side * (1 - t) * 90}deg` },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: "absolute" }, style]}>
      <Plate slug={slug} size={PLATE} />
    </Animated.View>
  );
}

/** Shown while the real request runs: dishes sail along an arc to Bao. It never holds the page. */
export function DishesToBao({ width }: { width: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ alignItems: "center", height: 250, justifyContent: "flex-end", overflow: "hidden" }}
    >
      <View style={{ alignItems: "center", height: 132, justifyContent: "center", width: 132 }}>
        {DISHES.map((slug, index) => (
          <FlyingDish key={slug} slug={slug} index={index} width={width} />
        ))}
        <Mascot pose="cooking" size={132} />
      </View>
    </View>
  );
}
