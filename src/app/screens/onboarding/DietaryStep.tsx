import { useEffect, useRef, useState } from "react";
import { LayoutAnimation, Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Search } from "@/components/ui/appSymbolIcons";

import { OnboardingOptionRow } from "@/components/onboarding/OnboardingOptionRow";
import { AppText, Chip, EmptyState, Input } from "@/components/ui";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { SPRING_SNAPPY } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";
import type { DietaryFlag } from "@/types/domain";
import {
  BUDGET_OPTIONS,
  POPULAR_DIETARY_FLAGS,
  SORTED_DIETARY_OPTIONS,
  filterDietaryOptions,
} from "./dietaryOptions";
import { AppSymbol } from "@/components/ui/AppSymbol";

interface DietaryStepProps {
  selected: DietaryFlag[];
  onToggle: (flag: DietaryFlag) => void;
  onClear: () => void;
  budget: number | undefined;
  onBudgetChange: (value: number | undefined) => void;
  /** false: the slider onboarding asks the budget on its own screen after this one. */
  showBudget?: boolean;
  /** Reports where the budget block starts in the parent scroll content, to scroll to it. */
  onBudgetLayout?: (y: number) => void;
}

/**
 * "Any dietary needs?" and the usual budget: a wrapping grid of chips, "No restrictions" as
 * the empty state, the nine popular diets in view and the other 20 behind "More diets" with a
 * search. The budget sits right below, so it is on screen without scrolling on a normal phone.
 */
export function DietaryStep({
  selected,
  onToggle,
  onClear,
  budget,
  onBudgetChange,
  showBudget = true,
  onBudgetLayout,
}: DietaryStepProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const shieldScale = useSharedValue(1);
  const isFiltered = selected.length > 0;
  useEffect(() => {
    if (reduceMotion) return;
    shieldScale.value = 0.88;
    shieldScale.value = withSpring(1, SPRING_SNAPPY);
  }, [isFiltered, reduceMotion, shieldScale]);
  const shieldStyle = useAnimatedStyle(() => ({
    transform: [{ scale: shieldScale.value }],
  }));
  // The step's own offset in the parent scroll plus the budget's offset inside the step.
  const stepY = useRef<number | null>(null);
  const budgetY = useRef<number | null>(null);
  const reportBudgetOffset = () => {
    if (stepY.current !== null && budgetY.current !== null) {
      onBudgetLayout?.(stepY.current + budgetY.current);
    }
  };
  const searching = query.trim().length > 0;
  const visible = expanded
    ? searching
      ? filterDietaryOptions(query, selected)
      : SORTED_DIETARY_OPTIONS
    : filterDietaryOptions("", selected);
  const hiddenCount = SORTED_DIETARY_OPTIONS.length - visible.length;

  return (
    <View
      onLayout={(event) => {
        stepY.current = event.nativeEvent.layout.y;
        reportBudgetOffset();
      }}
      style={{ flex: showBudget ? undefined : 1, gap: spacing[3], paddingHorizontal: spacing[3] }}
    >
      <AppText variant="bodySmall" tone="muted">
        Allergen details can be incomplete, so always check with the stall.
      </AppText>
      {expanded ? (
        <Input
          placeholder="Search dietary restrictions"
          value={query}
          onChangeText={setQuery}
          leftIcon={
            <AppSymbol
              name="magnifyingglass"
              fallback={Search}
              size={16}
              color={palette.textMuted}
            />
          }
        />
      ) : null}
      {searching ? null : (
        <OnboardingOptionRow
          role="checkbox"
          label="No restrictions"
          accessibilityLabel="Dietary preference None"
          accessibilityHint="Double tap to clear your dietary preferences"
          selected={selected.length === 0}
          onPress={onClear}
        />
      )}
      <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
        {visible.map((option) => {
          const isSelected = selected.includes(option.value);
          return (
            <Chip
              key={option.value}
              accessibilityRole="checkbox"
              label={option.label}
              accessibilityLabel={`Dietary preference ${option.label}`}
              accessibilityHint={
                isSelected
                  ? "Double tap to remove this dietary preference"
                  : "Double tap to add this dietary preference"
              }
              selected={isSelected}
              onPress={() => onToggle(option.value)}
            />
          );
        })}
        {!expanded && hiddenCount > 0 ? (
          <Chip
            label={`More diets (${hiddenCount})`}
            accessibilityLabel={`Show ${hiddenCount} more dietary preferences`}
            onPress={() => {
              if (!reduceMotion)
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setExpanded(true);
            }}
          />
        ) : null}
      </View>
      {searching && visible.length === 0 ? (
        <EmptyState
          kind="search"
          title="No match"
          body="Try another word, like halal, vegetarian or nuts."
        />
      ) : null}
      {!showBudget ? (
        <View
          style={{
            backgroundColor: palette.bgSoft,
            borderColor: palette.border,
            borderRadius: radii.xl,
            borderWidth: 1,
            gap: spacing[2.5],
            marginTop: "auto",
            padding: spacing[4],
          }}
        >
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
              gap: spacing[2],
            }}
          >
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
              <Animated.View
                style={[
                  {
                    alignItems: "center",
                    backgroundColor:
                      selected.length > 0 ? palette.successSoft : palette.orangeLight,
                    borderRadius: radii.md,
                    height: 30,
                    justifyContent: "center",
                    width: 30,
                  },
                  shieldStyle,
                ]}
              >
                <AppSymbol
                  name="accountDeletionInfo"
                  size={16}
                  color={selected.length > 0 ? palette.successText : palette.orangeText}
                />
              </Animated.View>
              <AppText variant="bodyBold">
                {selected.length > 0
                  ? `Strict filter · ${selected.length} active`
                  : "All Singapore dishes enabled"}
              </AppText>
            </View>
          </View>
          <View style={{ gap: spacing[1.5] }}>
            <AppText variant="micro" tone="secondary">
              {selected.length > 0
                ? "• Only verified matching dishes appear in your picks."
                : "• Explore hawker classics, cafes, and late-night eats."}
            </AppText>
            <AppText variant="micro" tone="secondary">
              {selected.length > 0
                ? "• Unlabelled or conflicting stalls are excluded automatically."
                : "• You can add dietary filters anytime in Settings."}
            </AppText>
          </View>
        </View>
      ) : null}
      {showBudget ? (
        <View
          onLayout={(event) => {
            budgetY.current = event.nativeEvent.layout.y;
            reportBudgetOffset();
          }}
          style={{ gap: spacing[3] }}
        >
          <AppText variant="h3" style={{ marginTop: spacing[1] }}>
            Usual budget per dish
          </AppText>
          <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
            {BUDGET_OPTIONS.map((option) => (
              <Chip
                key={option.label}
                label={option.label}
                accessibilityLabel={`Budget ${option.label}`}
                selected={budget === option.value}
                onPress={() => onBudgetChange(option.value)}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
