import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";
import * as Haptics from "@/lib/haptics";

import { AchievementBadgeArt } from "@/components/gamification/AchievementBadgeArt";
import { AchievementDetailPanel } from "@/components/gamification/AchievementDetailPanel";
import { AnimatedProgressBar } from "@/components/gamification/AnimatedProgressBar";
import { AppText, InfoPopup } from "@/components/ui";
import {
  countAchievementMedals,
  isNearAchievementUnlock,
  sortAchievementsForRetention,
  type AchievementFilter,
  type AchievementId,
  type AchievementRow,
} from "@/features/achievements/achievements";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { staggerDelay, usePressScale, useRiseIn } from "@/lib/motion/uiMotion";
import { useHungryTheme } from "@/theme";

interface AchievementsSectionProps {
  rows: AchievementRow[];
  onActionPress?: (row: AchievementRow) => void;
  pinnedIds?: readonly AchievementId[];
  onTogglePin?: (id: AchievementId) => void;
  onShareRow?: (row: AchievementRow) => void;
  reduceMotion?: boolean;
}

const FILTER_OPTIONS: readonly { id: AchievementFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "in_progress", label: "In progress" },
  { id: "completed", label: "Mastered" },
];

/** Tiered achievements: smart-sorted goals with medal tallies, filters, starter progress bars, and animations. */
export function AchievementsSection({
  rows,
  onActionPress,
  pinnedIds = [],
  onTogglePin,
  onShareRow,
  reduceMotion = false,
}: AchievementsSectionProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const prefersReducedMotion = useReduceMotion();
  const shouldReduceMotion = reduceMotion || prefersReducedMotion;
  const [filter, setFilter] = useState<AchievementFilter>("all");
  const [openId, setOpenId] = useState<AchievementId | null>(null);

  const unlocked = rows.filter((row) => row.level > 0).length;
  const medalCounts = useMemo(() => countAchievementMedals(rows), [rows]);
  const sortedRows = useMemo(() => sortAchievementsForRetention(rows), [rows]);
  const filteredRows = useMemo(() => {
    if (filter === "in_progress") {
      return sortedRows.filter((row) => !row.completed && row.progress > 0);
    }
    if (filter === "completed") {
      return sortedRows.filter((row) => row.completed);
    }
    return sortedRows;
  }, [filter, sortedRows]);

  const openRow = rows.find((row) => row.id === openId);
  const masteryFraction = rows.length > 0 ? unlocked / rows.length : 0;

  return (
    <View style={{ gap: spacing[3] }} testID="achievements-section">
      <View style={{ gap: spacing[2] }}>
        <View
          style={{
            alignItems: "baseline",
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <AppText variant="h2">Milestones</AppText>
          <AppText tone="muted" variant="bodySmall">
            {unlocked} of {rows.length} started
          </AppText>
        </View>

        <AnimatedProgressBar
          fraction={masteryFraction}
          minStarterFraction={0.08}
          height={6}
          fillColor={palette.orange}
          trackColor={palette.border}
          reduceMotion={shouldReduceMotion}
          accessibilityLabel={`${unlocked} of ${rows.length} milestones started`}
        />

        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            flexWrap: "wrap",
            gap: spacing[2],
            justifyContent: "space-between",
          }}
        >
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1.5] }}>
            {(
              [
                { label: "Gold", count: medalCounts.gold, dot: palette.medalGold },
                { label: "Silver", count: medalCounts.silver, dot: palette.medalSilver },
                { label: "Bronze", count: medalCounts.bronze, dot: palette.medalBronze },
              ] as const
            ).map((item) => (
              <View
                key={item.label}
                accessible
                accessibilityLabel={`${item.count} ${item.label} medals`}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  borderRadius: radii.pill,
                  borderWidth: 1,
                  flexDirection: "row",
                  gap: spacing[1],
                  paddingHorizontal: spacing[2.5],
                  paddingVertical: spacing[1],
                }}
              >
                <View
                  style={{
                    backgroundColor: item.dot,
                    borderRadius: radii.pill,
                    height: 8,
                    width: 8,
                  }}
                />
                <AppText variant="micro" style={{ fontWeight: "700" }}>
                  {item.count} {item.label}
                </AppText>
              </View>
            ))}
          </View>
        </View>

        <View style={{ flexDirection: "row", gap: spacing[2] }}>
          {FILTER_OPTIONS.map((option) => {
            const active = filter === option.id;
            return (
              <Pressable
                key={option.id}
                testID={`achievements-filter-${option.id}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!shouldReduceMotion) void Haptics.selectionAsync();
                  setFilter(option.id);
                }}
                style={({ pressed }) => ({
                  backgroundColor: active ? palette.orangeLight : palette.surface,
                  borderColor: active ? palette.orange : palette.border,
                  borderRadius: radii.pill,
                  borderWidth: 1,
                  opacity: pressed ? 0.85 : 1,
                  paddingHorizontal: spacing[3],
                  paddingVertical: spacing[1.5],
                })}
              >
                <AppText
                  variant="micro"
                  style={{
                    color: active ? palette.orangeText : palette.textSecondary,
                    fontWeight: active ? "800" : "600",
                  }}
                >
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      {filteredRows.length === 0 ? (
        <View
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderRadius: radii.lg,
            borderWidth: 1,
            padding: spacing[4],
          }}
        >
          <AppText tone="muted" variant="bodySmall">
            {filter === "completed"
              ? "No fully mastered milestones yet. Keep trying dishes to reach gold!"
              : "No milestones in progress yet. Try a dish or stall to start your first medal."}
          </AppText>
        </View>
      ) : (
        filteredRows.map((row, index) => (
          <AnimatedAchievementRow
            key={row.id}
            index={index}
            isPinned={pinnedIds.includes(row.id)}
            reduceMotion={shouldReduceMotion}
            row={row}
            onPress={() => {
              if (!shouldReduceMotion) void Haptics.selectionAsync();
              setOpenId(row.id);
            }}
          />
        ))
      )}

      <InfoPopup
        visible={Boolean(openRow)}
        label={openRow ? `${openRow.title} achievement details` : "Achievement details"}
        onClose={() => setOpenId(null)}
      >
        {openRow ? (
          <AchievementDetailPanel
            row={openRow}
            isPinned={pinnedIds.includes(openRow.id)}
            canPinMore={pinnedIds.length < 3}
            onActionPress={
              onActionPress
                ? (targetRow) => {
                    setOpenId(null);
                    onActionPress(targetRow);
                  }
                : undefined
            }
            onTogglePin={onTogglePin ? () => onTogglePin(openRow.id) : undefined}
            onShare={onShareRow ? () => onShareRow(openRow) : undefined}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </InfoPopup>
    </View>
  );
}

function AnimatedAchievementRow({
  row,
  index,
  isPinned,
  reduceMotion,
  onPress,
}: {
  row: AchievementRow;
  index: number;
  isPinned: boolean;
  reduceMotion: boolean;
  onPress: () => void;
}) {
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  const reached = row.level > 0;
  const nearUnlock = isNearAchievementUnlock(row);
  const remaining = Math.max(0, row.target - row.progress);
  const entranceStyle = useRiseIn(reduceMotion, {
    delay: staggerDelay(index, 40, 6),
    duration: 240,
    distance: 10,
  });
  const pressScale = usePressScale(reduceMotion);

  return (
    <Animated.View style={[entranceStyle, pressScale.animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Shows every level and what earns it"
        accessibilityLabel={`${row.title}, level ${row.level} of ${row.totalLevels}. ${row.progress} of ${row.target} ${row.unit}.`}
        onPress={onPress}
        onPressIn={pressScale.onPressIn}
        onPressOut={pressScale.onPressOut}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: palette.surface,
          borderColor: nearUnlock || reached ? palette.orange : palette.border,
          borderRadius: componentRadii.card,
          borderWidth: nearUnlock ? 1.5 : 1,
          flexDirection: "row",
          gap: spacing[3],
          opacity: pressed ? 0.92 : 1,
          padding: spacing[4],
        })}
      >
        <AchievementBadgeArt
          icon={row.icon}
          level={row.level}
          totalLevels={row.totalLevels}
          size={60}
        />
        <View style={{ flex: 1, gap: spacing[1.5] }}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: spacing[1.5],
              justifyContent: "space-between",
            }}
          >
            <AppText variant="bodyBold" numberOfLines={1} style={{ flexShrink: 1 }}>
              {row.title}
            </AppText>
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
              {isPinned ? (
                <View
                  style={{
                    backgroundColor: palette.bgSoft,
                    borderRadius: radii.pill,
                    paddingHorizontal: spacing[1.5],
                    paddingVertical: 2,
                  }}
                >
                  <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                    Pinned
                  </AppText>
                </View>
              ) : null}
              <AppText
                variant="micro"
                style={{
                  color: reached ? palette.orangeText : palette.textMuted,
                  fontWeight: "700",
                }}
              >
                {row.completed ? "Complete" : `Level ${row.level}/${row.totalLevels}`}
              </AppText>
            </View>
          </View>

          <AnimatedProgressBar
            fraction={row.fraction}
            minStarterFraction={0.08}
            height={8}
            delay={staggerDelay(index, 40, 6) + 80}
            fillColor={palette.orange}
            trackColor={palette.border}
            reduceMotion={reduceMotion}
          />

          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: spacing[2],
              justifyContent: "space-between",
            }}
          >
            <AppText tone="muted" variant="micro" numberOfLines={2} style={{ flex: 1 }}>
              {row.completed
                ? `${row.progress} ${row.unit}. Every level done.`
                : `${row.progress} / ${row.target} · ${row.description}`}
            </AppText>
            {nearUnlock ? (
              <View
                style={{
                  backgroundColor: palette.orangeLight,
                  borderRadius: radii.pill,
                  paddingHorizontal: spacing[2],
                  paddingVertical: 2,
                }}
              >
                <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "800" }}>
                  {remaining} more
                </AppText>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}
