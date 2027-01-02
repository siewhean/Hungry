import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { Plate } from "@/components/onboarding/Plate";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { SPRING_FLICK } from "@/lib/motion/presets";

const PLATE = 52;
const CLOSED_STEP = 14;
const OPEN_STEP = 26;

type FanPlateProps = { slug: string; index: number; open: boolean };

function FanPlate({ slug, index, open }: FanPlateProps) {
  const reduceMotion = useReduceMotion();
  const target = index * (open ? OPEN_STEP : CLOSED_STEP);
  const x = useSharedValue(target);
  useEffect(() => {
    x.set(reduceMotion ? target : withSpring(target, SPRING_FLICK));
  }, [reduceMotion, target, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <Animated.View style={[{ left: 0, position: "absolute", top: 0 }, style]}>
      <Plate slug={slug} size={PLATE} />
    </Animated.View>
  );
}

/** Three overlapping plates that fan out when their answer is chosen. */
export function PlateFan({ slugs, open }: { slugs: readonly string[]; open: boolean }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: PLATE, width: PLATE + OPEN_STEP * (slugs.length - 1) }}
    >
      {slugs.map((slug, index) => (
        <FanPlate key={slug} slug={slug} index={index} open={open} />
      ))}
    </View>
  );
}
