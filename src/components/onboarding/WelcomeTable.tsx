import { useEffect } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { Mascot } from "@/components/onboarding/Mascot";
import { Plate } from "@/components/onboarding/Plate";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";
import { EASE_OUT } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

const PLATES = ["laksa", "satay", "nasi-lemak", "ice-kacang", "chilli-crab", "roti-prata-curry"];
const SEAT_DEG = 360 / PLATES.length;
const SPIN_IN_MS = 1100;
/** One slow turn a minute: alive, but never pulling the eye from the words. */
const DRIFT_TURN_MS = 60_000;

/**
 * Bao at the middle of a turning table of local dishes. It spins in once, then drifts. A finger can
 * spin it, with a tick as each plate passes; the table never ticks on its own.
 */
export function WelcomeTable({ size }: { size: number }) {
  const { palette } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const turn = useSharedValue(0);
  const held = useSharedValue(false);
  const lastAngle = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      turn.set(0);
      return;
    }
    turn.set(-100);
    turn.set(
      withSequence(
        withTiming(0, { duration: SPIN_IN_MS, easing: EASE_OUT }),
        withRepeat(withTiming(360, { duration: DRIFT_TURN_MS, easing: Easing.linear }), -1),
      ),
    );
  }, [reduceMotion, turn]);

  useAnimatedReaction(
    () => Math.round(turn.get() / SEAT_DEG),
    (seat, previous) => {
      if (previous !== null && seat !== previous && held.get()) runOnJS(selectHaptic)();
    },
  );

  const middle = size / 2;
  const pan = Gesture.Pan()
    // Sideways only, so the page still scrolls under the finger at large text sizes.
    .activeOffsetX([-8, 8])
    .failOffsetY([-14, 14])
    .onStart((event) => {
      held.set(true);
      turn.set(turn.get());
      lastAngle.set(Math.atan2(event.y - middle, event.x - middle));
    })
    .onUpdate((event) => {
      const angle = Math.atan2(event.y - middle, event.x - middle);
      let delta = angle - lastAngle.get();
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      lastAngle.set(angle);
      turn.set(turn.get() + (delta * 180) / Math.PI);
    })
    .onEnd((event) => {
      if (reduceMotion) {
        held.set(false);
        return;
      }
      const x = event.x - middle;
      const y = event.y - middle;
      const reach = Math.max(x * x + y * y, 1);
      const velocity = (((x * event.velocityY - y * event.velocityX) / reach) * 180) / Math.PI;
      turn.set(
        withDecay({ velocity, deceleration: 0.996 }, (finished) => {
          if (!finished) return;
          held.set(false);
          const from = turn.get();
          turn.set(
            withRepeat(
              withTiming(from + 360, { duration: DRIFT_TURN_MS, easing: Easing.linear }),
              -1,
            ),
          );
        }),
      );
    });

  const turnStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  const plate = size * 0.31;
  const orbit = middle - plate / 2;
  const bao = size * 0.37;

  return (
    <GestureDetector gesture={pan}>
      <View style={{ alignItems: "center", height: size, justifyContent: "center", width: size }}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ height: size, position: "absolute", width: size }}
        >
          <View
            style={{
              backgroundColor: palette.orangeLight,
              borderRadius: middle,
              bottom: plate * 0.3,
              left: plate * 0.3,
              position: "absolute",
              right: plate * 0.3,
              top: plate * 0.3,
            }}
          />
          <Animated.View style={[{ height: size, width: size }, turnStyle]}>
            {PLATES.map((slug, index) => {
              const angle = ((index * SEAT_DEG - 90) * Math.PI) / 180;
              return (
                <Plate
                  key={slug}
                  slug={slug}
                  size={plate}
                  style={{
                    left: middle + orbit * Math.cos(angle) - plate / 2,
                    position: "absolute",
                    top: middle + orbit * Math.sin(angle) - plate / 2,
                  }}
                />
              );
            })}
          </Animated.View>
        </View>
        <Mascot
          pose="wave"
          size={bao}
          testID="welcome-bao-mascot"
          accessibilityLabel="Bao, your Hungry guide"
        />
      </View>
    </GestureDetector>
  );
}
