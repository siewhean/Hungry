import { useRef, useState } from "react";
import { LayoutAnimation, Pressable, View } from "react-native";
import { Check, Search } from "@/components/ui/appSymbolIcons";

import { AppText, Chip, EmptyState, Input, PressableScale } from "@/components/ui";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";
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
  const { palette, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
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
      style={{ gap: spacing[3], paddingHorizontal: spacing[3] }}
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
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
        {searching ? null : (
          <DietChip
            label="No restrictions"
            accessibilityLabel="Dietary preference None"
            hint="Double tap to clear your dietary preferences"
            selected={selected.length === 0}
            onPress={onClear}
          />
        )}
        {visible.map((option) => {
          const isSelected = selected.includes(option.value);
          return (
            <DietChip
              key={option.value}
              label={option.label}
              accessibilityLabel={`Dietary preference ${option.label}`}
              hint={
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
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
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

function DietChip({
  label,
  accessibilityLabel,
  hint,
  selected,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  hint: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { componentRadii, componentSizes, palette, spacing } = useHungryTheme();
  return (
    <PressableScale
      onPress={() => {
        selectHaptic();
        onPress();
      }}
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={hint}
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      style={{
        alignItems: "center",
        backgroundColor: selected ? palette.orangeLight : palette.surface,
        borderColor: selected ? palette.orange : palette.border,
        borderRadius: componentRadii.button,
        borderWidth: 1,
        flexDirection: "row",
        gap: spacing[1],
        justifyContent: "center",
        minHeight: componentSizes.touchTarget,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[2],
      }}
    >
      {selected ? (
        <AppSymbol name="checkmark" fallback={Check} size={14} color={palette.orangeText} />
      ) : null}
      <AppText
        style={{
          color: selected ? palette.orangeText : palette.textSecondary,
          fontWeight: selected ? "700" : "500",
        }}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </PressableScale>
  );
}
