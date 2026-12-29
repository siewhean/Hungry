/**
 * FoodCredBadge — displays the user's current Food Cred tier and optional
 * point total. Designed for profile header and other compact surfaces.
 *
 * Sizes:
 *   sm — inline next to username (level name only)
 *   md — profile card (level name + point total)
 *   lg — full cred panel (level name + points + progress bar)
 */

import { View, StyleSheet, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useEffect } from "react";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { Badge } from "@/components/ui/Badge";
import { useHungryTheme } from "@/theme";
import { AppText } from "@/components/ui/AppText";
import { useFoodCredStore, FOOD_CRED_LEVELS } from "@/store/useFoodCredStore";
import { resolveFoodCredLevel, resolveLevelProgress } from "@/constants/foodCredConfig";
import { getDataTrustDisclosure } from "@/lib/services/dataTrustDisclosure";

interface FoodCredBadgeProps {
  size?: "sm" | "md" | "lg";
  showPoints?: boolean;
  style?: ViewStyle;
  pillStyle?: ViewStyle;
}

export function FoodCredBadge({
  size = "md",
  showPoints = false,
  style,
  pillStyle,
}: FoodCredBadgeProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const totalPoints = useFoodCredStore((s) => s.totalPoints);
  const reduceMotion = useReduceMotion();
  const currentLevel = resolveFoodCredLevel(totalPoints);
  const levelProgress = resolveLevelProgress(totalPoints);
  const isMaxLevel = currentLevel.index >= FOOD_CRED_LEVELS.length - 1;
  const disclosure = getDataTrustDisclosure("foodCred");

  // Animate progress bar fill
  const progressWidth = useSharedValue(0);
  useEffect(() => {
    progressWidth.value = reduceMotion
      ? levelProgress
      : withSpring(levelProgress, { damping: 18, stiffness: 120 });
  }, [levelProgress, progressWidth, reduceMotion]);

  const progressStyle = useAnimatedStyle(() => ({
    width: `${Math.min(progressWidth.value * 100, 100)}%`,
  }));

  if (size === "sm") {
    return <Badge label={currentLevel.name} tone="orange" style={style} pillStyle={pillStyle} />;
  }

  if (size === "md") {
    return (
      <View style={[styles.row, style]}>
        <Badge label={currentLevel.name} tone="orange" />
        {showPoints && (
          <AppText tone="muted" variant="micro" style={{ marginLeft: spacing[2] }}>
            {totalPoints} pts
          </AppText>
        )}
        <AppText tone="muted" variant="micro" style={{ marginLeft: spacing[2] }}>
          {disclosure}
        </AppText>
      </View>
    );
  }

  // size === "lg" — full panel with progress bar
  const nextLevel = isMaxLevel ? null : FOOD_CRED_LEVELS[currentLevel.index + 1];
  return (
    <View style={{ gap: spacing[2] }}>
      {/* Header row */}
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <View style={styles.row}>
          <Badge label={currentLevel.name} tone="orange" />
        </View>
        <AppText tone="muted" variant="bodySmall">
          {totalPoints} pts
        </AppText>
      </View>
      <AppText tone="muted" variant="micro">
        {disclosure}
      </AppText>

      {/* Progress bar */}
      {!isMaxLevel && nextLevel && (
        <>
          <View
            style={[
              styles.progressTrack,
              {
                backgroundColor: palette.border,
                borderRadius: radii.pill,
                height: 6,
              },
            ]}
          >
            <Animated.View
              style={[
                styles.progressFill,
                progressStyle,
                {
                  backgroundColor: palette.orange,
                  borderRadius: radii.pill,
                  height: 6,
                },
              ]}
            />
          </View>
          <AppText tone="muted" variant="micro">
            {nextLevel.minPoints - totalPoints} pts to {nextLevel.name}
          </AppText>
        </>
      )}
      {isMaxLevel && (
        <AppText tone="muted" variant="micro">
          Maximum level reached
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  progressFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
  },
  progressTrack: {
    overflow: "hidden",
    position: "relative",
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
  },
});
