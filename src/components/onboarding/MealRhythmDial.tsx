import { useEffect } from "react";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { AppText } from "@/components/ui";
import {
  DEFAULT_MEAL_TIME,
  MEAL_KEYS,
  MEAL_LABELS,
  formatMealTime,
  type MealKey,
  type MealTimes,
} from "@/features/onboarding/mealTimes";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { SPRING_DEFAULT, SPRING_SNAPPY } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

type Props = {
  times: MealTimes;
  focusedMeal: MealKey | null;
  onSelectMeal: (meal: MealKey) => void;
};

const DIAL_SIZE = 156;
const RING_RADIUS = 60;
const NODE_SIZE = 28;

const MEAL_SHORT: Record<MealKey, string> = {
  breakfast: "B",
  lunch: "L",
  dinner: "D",
  supper: "S",
};

/**
 * Converts a 24-hour "HH:MM" string into clockwise degrees where 00:00 is 0° (top)
 * and 12:00 is 180° (bottom).
 */
export function mealTimeToDegrees(time: string): number {
  const [rawHours, rawMinutes] = time.split(":");
  const hours = Number(rawHours);
  const minutes = Number(rawMinutes);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  const totalHours = (((hours + minutes / 60) % 24) + 24) % 24;
  return (totalHours / 24) * 360;
}

function DialMealNode({
  meal,
  active,
  focused,
  degrees,
  reduceMotion,
  onSelectMeal,
}: {
  meal: MealKey;
  active: boolean;
  focused: boolean;
  degrees: number;
  reduceMotion: boolean;
  onSelectMeal: (meal: MealKey) => void;
}) {
  const { palette } = useHungryTheme();
  const nodeAngle = useSharedValue(degrees);
  const nodeScale = useSharedValue(focused ? 1.14 : active ? 1 : 0.9);
  const haloOpacity = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    const targetScale = focused ? 1.14 : active ? 1 : 0.9;
    const targetHalo = focused ? 1 : 0;
    if (reduceMotion) {
      nodeAngle.value = degrees;
      nodeScale.value = targetScale;
      haloOpacity.value = targetHalo;
      return;
    }
    nodeAngle.value = withSpring(degrees, SPRING_DEFAULT);
    nodeScale.value = withSpring(targetScale, SPRING_SNAPPY);
    haloOpacity.value = withSpring(targetHalo, SPRING_SNAPPY);
  }, [active, degrees, focused, haloOpacity, nodeAngle, nodeScale, reduceMotion]);

  const armStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${nodeAngle.value}deg` }],
  }));

  const innerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-nodeAngle.value}deg` }, { scale: nodeScale.value }],
  }));

  const haloStyle = useAnimatedStyle(() => ({
    opacity: haloOpacity.value * 0.45,
    transform: [{ scale: 1 + haloOpacity.value * 0.22 }],
  }));

  const center = DIAL_SIZE / 2;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        {
          height: DIAL_SIZE,
          left: 0,
          position: "absolute",
          top: 0,
          width: DIAL_SIZE,
          zIndex: focused ? 4 : 3,
        },
        armStyle,
      ]}
    >
      <Animated.View
        style={[
          {
            height: NODE_SIZE,
            left: center - NODE_SIZE / 2,
            position: "absolute",
            top: center - RING_RADIUS - NODE_SIZE / 2,
            width: NODE_SIZE,
          },
          innerStyle,
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              borderColor: palette.orange,
              borderRadius: NODE_SIZE / 2,
              borderWidth: 2,
              bottom: -2,
              left: -2,
              position: "absolute",
              right: -2,
              top: -2,
            },
            haloStyle,
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Focus ${MEAL_LABELS[meal]} on dial`}
          onPress={() => onSelectMeal(meal)}
          style={{
            alignItems: "center",
            backgroundColor: active ? palette.orange : palette.inverseSurfaceSoft,
            borderColor: focused ? palette.white : "transparent",
            borderRadius: NODE_SIZE / 2,
            borderWidth: focused ? 2 : 1,
            height: NODE_SIZE,
            justifyContent: "center",
            width: NODE_SIZE,
          }}
        >
          <AppText
            variant="micro"
            style={{
              color: active ? palette.white : palette.inverseTextSecondary,
              fontSize: 11,
              fontWeight: "800",
            }}
          >
            {MEAL_SHORT[meal]}
          </AppText>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Claude Duet-inspired 24-hour radial meal clock. Shows Breakfast, Lunch, Dinner and Supper
 * orbiting a 24-hour ring with a critically damped terracotta hand pointing to the focused meal's time.
 */
export function MealRhythmDial({ times, focusedMeal, onSelectMeal }: Props) {
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const activeFocus = focusedMeal ?? MEAL_KEYS.find((meal) => Boolean(times[meal])) ?? "lunch";
  const focusTime = times[activeFocus] ?? DEFAULT_MEAL_TIME[activeFocus];
  const targetDegrees = mealTimeToDegrees(focusTime);
  const handAngle = useSharedValue(targetDegrees);
  const readoutScale = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      handAngle.value = targetDegrees;
      readoutScale.value = 1;
      return;
    }
    handAngle.value = withSpring(targetDegrees, SPRING_DEFAULT);
    readoutScale.value = 0.93;
    readoutScale.value = withSpring(1, SPRING_SNAPPY);
  }, [activeFocus, focusTime, handAngle, readoutScale, reduceMotion, targetDegrees]);

  const handStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${handAngle.value}deg` }],
  }));

  const readoutStyle = useAnimatedStyle(() => ({
    transform: [{ scale: readoutScale.value }],
  }));

  const isDark = colorScheme === "dark";
  const dialBg = isDark ? palette.surface : palette.navy;
  const center = DIAL_SIZE / 2;

  return (
    <View style={{ alignItems: "center", justifyContent: "center" }}>
      <View
        style={{
          alignItems: "center",
          backgroundColor: dialBg,
          borderColor: isDark ? palette.border : palette.navy,
          borderRadius: DIAL_SIZE / 2,
          borderWidth: 1,
          height: DIAL_SIZE,
          justifyContent: "center",
          position: "relative",
          width: DIAL_SIZE,
          boxShadow: "0px 10px 24px rgba(15, 23, 42, 0.14)",
        }}
      >
        {/* Subtle inner ring */}
        <View
          pointerEvents="none"
          style={{
            borderColor: palette.inverseSurfaceSoft,
            borderRadius: (RING_RADIUS * 2) / 2,
            borderWidth: 1,
            height: RING_RADIUS * 2,
            position: "absolute",
            width: RING_RADIUS * 2,
          }}
        />

        {/* 12 subtle radial tick marks */}
        {Array.from({ length: 12 }).map((_, tick) => {
          const deg = tick * 30;
          return (
            <View
              key={deg}
              pointerEvents="none"
              style={{
                height: DIAL_SIZE,
                left: center - 1,
                position: "absolute",
                top: 0,
                transform: [{ rotate: `${deg}deg` }],
                width: 2,
              }}
            >
              <View
                style={{
                  backgroundColor: palette.inverseSurfaceStrong,
                  borderRadius: 1,
                  height: tick % 3 === 0 ? 7 : 4,
                  marginTop: 5,
                  width: 1.5,
                }}
              />
            </View>
          );
        })}

        {/* 00:00 top & 12:00 bottom markers */}
        <AppText
          variant="micro"
          style={{
            color: palette.inverseTextMuted,
            fontSize: 10,
            position: "absolute",
            top: 13,
          }}
        >
          12a
        </AppText>
        <AppText
          variant="micro"
          style={{
            bottom: 13,
            color: palette.inverseTextMuted,
            fontSize: 10,
            position: "absolute",
          }}
        >
          12p
        </AppText>

        {/* Rotating clock hand */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              height: DIAL_SIZE,
              left: center - 1.5,
              position: "absolute",
              top: 0,
              width: 3,
            },
            handStyle,
          ]}
        >
          <View
            style={{
              backgroundColor: palette.orange,
              borderRadius: radii.pill,
              height: RING_RADIUS - 8,
              marginTop: center - (RING_RADIUS - 8),
              width: 2.5,
            }}
          />
        </Animated.View>

        {/* Center readout */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              alignItems: "center",
              backgroundColor: dialBg,
              borderColor: palette.inverseSurfaceSoft,
              borderRadius: radii.pill,
              borderWidth: 1,
              paddingHorizontal: spacing[2],
              paddingVertical: spacing[1],
              zIndex: 2,
            },
            readoutStyle,
          ]}
        >
          <AppText
            variant="micro"
            style={{ color: palette.white, fontWeight: "800", lineHeight: 14 }}
          >
            {MEAL_LABELS[activeFocus]}
          </AppText>
          <AppText
            variant="micro"
            style={{
              color: times[activeFocus] ? palette.orange : palette.inverseTextMuted,
              fontSize: 11,
              fontWeight: "700",
              lineHeight: 13,
            }}
          >
            {times[activeFocus] ? formatMealTime(focusTime) : "Tap to set"}
          </AppText>
        </Animated.View>

        {/* 4 interactive orbiting meal nodes */}
        {MEAL_KEYS.map((meal) => (
          <DialMealNode
            key={meal}
            meal={meal}
            active={Boolean(times[meal])}
            focused={focusedMeal === meal}
            degrees={mealTimeToDegrees(times[meal] ?? DEFAULT_MEAL_TIME[meal])}
            reduceMotion={reduceMotion}
            onSelectMeal={onSelectMeal}
          />
        ))}
      </View>
    </View>
  );
}
