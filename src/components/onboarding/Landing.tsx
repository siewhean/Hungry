import { NavigationContext } from "@react-navigation/native";
import { useContext, useEffect, useRef, type ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { EASE_OUT } from "@/lib/motion/presets";

const LANDING_MS = 420;
/** With the ease-out curve the piece looks settled well before the animation formally ends. */
const SETTLED_AT = 0.6;

type Props = {
  children: ReactNode;
  /** When this piece starts to move, after the page opened. */
  delay?: number;
  /** Where it comes from, relative to where it ends. */
  fromX?: number;
  fromY?: number;
  fromScale?: number;
  /** Called once as the piece settles (a haptic). Never under Reduce Motion or off screen. */
  onLand?: () => void;
  style?: StyleProp<ViewStyle>;
};

/** A piece of a picture that travels in and settles once. Reduce Motion shows it in place. */
export function Landing({
  children,
  delay = 0,
  fromX = 0,
  fromY = 0,
  fromScale = 0.7,
  onLand,
  style,
}: Props) {
  const reduceMotion = useReduceMotion();
  const navigation = useContext(NavigationContext);
  const progress = useSharedValue(reduceMotion ? 1 : 0);
  const onLandRef = useRef(onLand);
  onLandRef.current = onLand;

  useEffect(() => {
    if (reduceMotion) {
      progress.set(1);
      return;
    }
    progress.set(withDelay(delay, withTiming(1, { duration: LANDING_MS, easing: EASE_OUT })));
    const timer = setTimeout(
      () => {
        // The person may already be on the next page: a buzz there would belong to nothing.
        if (navigation?.isFocused?.() === false) return;
        onLandRef.current?.();
      },
      delay + LANDING_MS * SETTLED_AT,
    );
    return () => clearTimeout(timer);
  }, [delay, navigation, progress, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => {
    const away = 1 - progress.get();
    return {
      opacity: Math.min(1, progress.get() * 2),
      transform: [
        { translateX: fromX * away },
        { translateY: fromY * away },
        { scale: 1 - (1 - fromScale) * away },
      ],
    };
  });

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}
