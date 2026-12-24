import { useEffect } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Check, Share2, Star, X } from "@/components/ui/appSymbolIcons";

import { AchievementBadgeArt } from "@/components/gamification/AchievementBadgeArt";
import { AnimatedProgressBar } from "@/components/gamification/AnimatedProgressBar";
import { Button } from "@/components/ui";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import {
  ACHIEVEMENT_ACTION_CTA,
  ACHIEVEMENT_DEFINITIONS,
  ACHIEVEMENT_REWARD_FLAIR,
  type AchievementRow,
} from "@/features/achievements/achievements";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { EASE_OUT, staggerDelay, useRiseIn, useScaleIn } from "@/lib/motion/uiMotion";
import { useHungryTheme } from "@/theme";

interface AchievementDetailPanelProps {
  row: AchievementRow;
  onClose: () => void;
  onActionPress?: (row: AchievementRow) => void;
  isPinned?: boolean;
  canPinMore?: boolean;
  onTogglePin?: () => void;
  onShare?: () => void;
}

/**
 * An achievement opened up: animated medal reveal, starter progress bar, tier checklist,
 * reward flair status, and a one-tap CTA for the next milestone.
 */
export function AchievementDetailPanel({
  row,
  onClose,
  onActionPress,
  isPinned = false,
  canPinMore = true,
  onTogglePin,
  onShare,
}: AchievementDetailPanelProps) {
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const definition = ACHIEVEMENT_DEFINITIONS.find((item) => item.id === row.id);
  const actionCta = ACHIEVEMENT_ACTION_CTA[row.id];
  const rewardFlair = ACHIEVEMENT_REWARD_FLAIR[row.id];
  const remaining = Math.max(0, row.target - row.progress);
  const medalScale = useSharedValue(reduceMotion ? 1 : 0.86);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(medalScale);
      medalScale.set(1);
      return;
    }
    medalScale.set(0.86);
    medalScale.set(
      withSequence(
        withTiming(1.06, { duration: 150, easing: EASE_OUT }),
        withSpring(1, { damping: 13, stiffness: 210 }),
      ),
    );
    return () => {
      cancelAnimation(medalScale);
    };
  }, [medalScale, reduceMotion, row.id]);

  const medalAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: medalScale.get() }],
  }));

  return (
    <View
      testID={`achievement-detail-${row.id}`}
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderRadius: componentRadii.card,
        borderWidth: 1,
        gap: spacing[4],
        padding: spacing[4],
        width: "100%",
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
        <Animated.View style={medalAnimatedStyle}>
          <AchievementBadgeArt
            icon={row.icon}
            level={row.level}
            totalLevels={row.totalLevels}
            size={72}
          />
        </Animated.View>
        <View style={{ flex: 1, gap: spacing[0.5] }}>
          <AppText variant="h3">{row.title}</AppText>
          <AppText variant="bodySmall" tone="secondary">
            {row.completed
              ? `Every level done · ${row.progress} ${row.unit}`
              : row.level > 0
                ? `Level ${row.level} of ${row.totalLevels} · ${row.progress} ${row.unit}`
                : `Not started · ${row.progress} ${row.unit}`}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Close ${row.title}`}
          hitSlop={10}
          onPress={onClose}
          style={{
            alignItems: "center",
            backgroundColor: palette.bgSoft,
            borderRadius: radii.pill,
            height: 32,
            justifyContent: "center",
            width: 32,
          }}
        >
          <AppSymbol name="xmark" fallback={X} size={16} color={palette.textSecondary} />
        </Pressable>
      </View>

      <AnimatedProgressBar
        fraction={row.fraction}
        minStarterFraction={0.08}
        height={8}
        fillColor={palette.orange}
        trackColor={palette.border}
        reduceMotion={reduceMotion}
      />

      {row.level >= rewardFlair.unlockLevel ? (
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette.orangeLight,
            borderColor: palette.orange,
            borderRadius: radii.md,
            borderWidth: 1,
            flexDirection: "row",
            gap: spacing[2],
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[2],
          }}
        >
          <AppSymbol name="star.fill" fallback={Star} size={15} color={palette.orangeText} />
          <AppText
            variant="micro"
            style={{ color: palette.orangeText, flex: 1, fontWeight: "700" }}
          >
            Unlocked Munchy flair: {rewardFlair.label} (wear in Munchy Wardrobe)
          </AppText>
        </View>
      ) : null}

      {definition ? (
        <View style={{ gap: spacing[2.5] }}>
          <AppText variant="bodySmallBold">Levels</AppText>
          {definition.tiers.map((tier, index) => (
            <TierRow
              key={tier}
              index={index}
              label={definition.describe(tier)}
              reached={index < row.level}
              reduceMotion={reduceMotion}
            />
          ))}
        </View>
      ) : null}

      {row.completed ? null : (
        <View
          style={{
            backgroundColor: palette.bgSoft,
            borderRadius: radii.md,
            gap: spacing[2.5],
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[2.5],
          }}
        >
          <AppText variant="bodySmall">
            {`${remaining} more ${row.unit} to reach level ${row.level + 1}.`}
          </AppText>
          {onActionPress ? (
            <Button
              label={actionCta.label}
              size="sm"
              variant="primary"
              onPress={() => onActionPress(row)}
              testID={`achievement-cta-${row.id}`}
            />
          ) : null}
        </View>
      )}

      {row.level > 0 && (onTogglePin || onShare) ? (
        <View style={{ flexDirection: "row", gap: spacing[2] }}>
          {onTogglePin ? (
            <Button
              label={
                isPinned
                  ? "Pinned to Profile"
                  : canPinMore
                    ? "Pin to Profile"
                    : "Pin (replaces oldest)"
              }
              size="sm"
              variant={isPinned ? "secondary" : "ghost"}
              onPress={onTogglePin}
              style={{ flex: 1 }}
              testID={`achievement-pin-${row.id}`}
            />
          ) : null}
          {onShare ? (
            <Button
              label="Share"
              size="sm"
              variant="secondary"
              leftIcon={
                <AppSymbol
                  name="square.and.arrow.up"
                  fallback={Share2}
                  size={15}
                  color={palette.text}
                />
              }
              onPress={onShare}
              style={{ flex: onTogglePin ? 0.65 : 1 }}
              testID={`achievement-share-${row.id}`}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function TierRow({
  index,
  label,
  reached,
  reduceMotion,
}: {
  index: number;
  label: string;
  reached: boolean;
  reduceMotion: boolean;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const riseStyle = useRiseIn(reduceMotion, {
    delay: staggerDelay(index, 35, 6),
    duration: 200,
    distance: 6,
  });
  const checkScaleStyle = useScaleIn(reduceMotion || !reached);

  return (
    <Animated.View
      accessible
      accessibilityLabel={`Level ${index + 1}, ${label}, ${reached ? "reached" : "not yet"}`}
      style={[{ alignItems: "center", flexDirection: "row", gap: spacing[2.5] }, riseStyle]}
    >
      <Animated.View
        style={[
          {
            alignItems: "center",
            backgroundColor: reached ? palette.orange : palette.bgSoft,
            borderRadius: radii.pill,
            height: 22,
            justifyContent: "center",
            width: 22,
          },
          reached ? checkScaleStyle : undefined,
        ]}
      >
        {reached ? (
          <AppSymbol name="checkmark" fallback={Check} size={14} color={palette.textOnOrange} />
        ) : (
          <AppText variant="micro" tone="muted">
            {index + 1}
          </AppText>
        )}
      </Animated.View>
      <AppText variant="bodySmall" tone={reached ? undefined : "muted"} style={{ flex: 1 }}>
        {label}
      </AppText>
    </Animated.View>
  );
}
