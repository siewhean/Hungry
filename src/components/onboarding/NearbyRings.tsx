import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { Landing } from "@/components/onboarding/Landing";
import { Mascot } from "@/components/onboarding/Mascot";
import { Plate } from "@/components/onboarding/Plate";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";
import { EASE_OUT } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

/** Ring diameters and plate places as shares of the picture, so it scales to any phone. */
const RINGS = [0.44, 0.72, 1];
const DISHES = [
  { slug: "laksa", x: 0.16, y: 0.3, size: 0.25 },
  { slug: "kaya-toast", x: 0.8, y: 0.2, size: 0.2 },
  { slug: "satay", x: 0.88, y: 0.66, size: 0.25 },
  { slug: "chendol", x: 0.23, y: 0.84, size: 0.2 },
  { slug: "duck-rice", x: 0.52, y: 0.08, size: 0.17 },
];
const FIRST_DISH_MS = 260;
const DISH_STEP_MS = 130;

function Ring({ share, index, size }: { share: number; index: number; size: number }) {
  const { palette } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const spread = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    spread.set(
      reduceMotion ? 1 : withDelay(index * 120, withTiming(1, { duration: 700, easing: EASE_OUT })),
    );
  }, [index, reduceMotion, spread]);
  const style = useAnimatedStyle(() => ({
    opacity: spread.get(),
    transform: [{ scale: 0.3 + spread.get() * 0.7 }],
  }));
  const diameter = size * share;
  return (
    <Animated.View
      style={[
        {
          backgroundColor: index === 0 ? palette.orangeLight : undefined,
          borderColor: palette.orange,
          borderRadius: diameter / 2,
          borderWidth: 1.5,
          height: diameter,
          left: (size - diameter) / 2,
          position: "absolute",
          top: (size - diameter) / 2,
          width: diameter,
        },
        style,
      ]}
    >
      {/* The further out, the fainter. */}
      <View
        style={{
          backgroundColor: palette.bg,
          borderRadius: diameter / 2,
          flex: 1,
          margin: -1.5,
          opacity: index * 0.38,
        }}
      />
    </Animated.View>
  );
}

/** What location is for, as a picture: rings spread from Bao and dishes land around it. */
export function NearbyRings({ size }: { size: number }) {
  const bao = size * 0.36;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ alignItems: "center", height: size, justifyContent: "center", width: size }}
    >
      {RINGS.map((share, index) => (
        <Ring key={share} share={share} index={index} size={size} />
      )).reverse()}
      <Mascot pose="clipboard" size={bao} testID="location-bao-mascot" />
      {DISHES.map((dish, index) => {
        const plate = size * dish.size;
        return (
          <Landing
            key={dish.slug}
            delay={FIRST_DISH_MS + index * DISH_STEP_MS}
            fromY={-28}
            fromScale={0.5}
            onLand={selectHaptic}
            style={{
              left: dish.x * size - plate / 2,
              position: "absolute",
              top: dish.y * size - plate / 2,
            }}
          >
            <Plate slug={dish.slug} size={plate} />
          </Landing>
        );
      })}
    </View>
  );
}
