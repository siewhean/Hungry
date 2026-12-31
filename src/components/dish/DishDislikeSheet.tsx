import { useState } from "react";
import { Pressable, View } from "react-native";
import { X } from "@/components/ui/appSymbolIcons";
import * as Haptics from "@/lib/haptics";

import { AppSymbol, AppText, Button } from "@/components/ui";
import {
  getSelectableDishAvoidTokens,
  type AxisPenaltyKey,
  type DislikeReason,
  type PreferenceDishInput,
} from "@/lib/ai/preferenceEngineV3";
import { useHungryTheme } from "@/theme";

interface DishDislikeSheetProps {
  dish: PreferenceDishInput;
  onSelectFeedback: (feedback: {
    action: "dislike" | "snooze";
    reason?: DislikeReason;
    avoidTokens?: string[];
  }) => void;
  onClose: () => void;
}

const AXIS_LIMIT_OPTIONS: readonly {
  key: AxisPenaltyKey;
  label: string;
  axis: "spicy" | "sweet" | "rich" | "salty" | "sour";
}[] = [
  { key: "too_spicy", label: "Too spicy", axis: "spicy" },
  { key: "too_sweet", label: "Too sweet", axis: "sweet" },
  { key: "too_rich", label: "Too rich / oily", axis: "rich" },
  { key: "too_salty", label: "Too salty", axis: "salty" },
];

/**
 * Reason-scoped negative feedback sheet for Dish Detail:
 * lets diners avoid a specific ingredient, dish style, or flavour intensity
 * without distorting unrelated taste preferences.
 */
export function DishDislikeSheet({ dish, onSelectFeedback, onClose }: DishDislikeSheetProps) {
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  const selectableTokens = getSelectableDishAvoidTokens(dish);
  const [selectedTokens, setSelectedTokens] = useState<string[]>([]);

  const toggleToken = (key: string) => {
    void Haptics.selectionAsync();
    setSelectedTokens((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const relevantAxisLimits = AXIS_LIMIT_OPTIONS.filter(
    (opt) => (dish.tasteVector?.[opt.axis] ?? 0) >= 6,
  );
  const axisChoices =
    relevantAxisLimits.length > 0 ? relevantAxisLimits : AXIS_LIMIT_OPTIONS.slice(0, 3);

  return (
    <View
      testID="dish-dislike-sheet"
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
      <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="h3">Not for you?</AppText>
          <AppText variant="micro" tone="muted">
            Tell Hungry why so we stop recommending dishes like this.
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close feedback sheet"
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

      {selectableTokens.length > 0 ? (
        <View style={{ gap: spacing[2] }}>
          <AppText variant="bodySmallBold">Avoid an ingredient or flavour</AppText>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1.5] }}>
            {selectableTokens.map((tok) => {
              const active = selectedTokens.includes(tok.key);
              return (
                <Pressable
                  key={tok.key}
                  testID={`dislike-token-${tok.key}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => toggleToken(tok.key)}
                  style={({ pressed }) => ({
                    backgroundColor: active ? palette.orangeLight : palette.bgSoft,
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
                      color: active ? palette.orangeText : palette.text,
                      fontWeight: active ? "800" : "600",
                    }}
                  >
                    {tok.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          {selectedTokens.length > 0 ? (
            <Button
              label={`Avoid ${selectedTokens.length === 1 ? "this ingredient" : `${selectedTokens.length} ingredients`}`}
              size="sm"
              variant="primary"
              onPress={() =>
                onSelectFeedback({
                  action: "dislike",
                  reason: "ingredient",
                  avoidTokens: selectedTokens,
                })
              }
              testID="dislike-confirm-ingredients"
            />
          ) : null}
        </View>
      ) : null}

      <View style={{ gap: spacing[2] }}>
        <AppText variant="bodySmallBold">Flavour intensity</AppText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1.5] }}>
          {axisChoices.map((opt) => (
            <Pressable
              key={opt.key}
              testID={`dislike-axis-${opt.key}`}
              accessibilityRole="button"
              onPress={() =>
                onSelectFeedback({
                  action: "dislike",
                  reason: opt.key,
                })
              }
              style={({ pressed }) => ({
                backgroundColor: pressed ? palette.border : palette.bgSoft,
                borderColor: palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[1.5],
              })}
            >
              <AppText variant="micro" style={{ fontWeight: "600" }}>
                {opt.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={{ gap: spacing[2] }}>
        <AppText variant="bodySmallBold">Why not this dish?</AppText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1.5] }}>
          {(
            [
              { reason: "too_expensive", label: "Too expensive" },
              { reason: "too_far", label: "Too far" },
              { reason: "not_hungry_for_this", label: "Not hungry for this" },
              { reason: "already_eaten_recently", label: "Already eaten recently" },
              { reason: "cuisine", label: "Don't like this cuisine" },
              { reason: "dietary", label: "Dietary restriction" },
            ] as const
          ).map((opt) => (
            <Pressable
              key={opt.reason}
              testID={`dislike-reason-${opt.reason}`}
              accessibilityRole="button"
              onPress={() =>
                onSelectFeedback({
                  action: "dislike",
                  reason: opt.reason,
                })
              }
              style={({ pressed }) => ({
                backgroundColor: pressed ? palette.border : palette.bgSoft,
                borderColor: palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[1.5],
              })}
            >
              <AppText variant="micro" style={{ fontWeight: "600" }}>
                {opt.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={{ gap: spacing[2] }}>
        <Button
          label="Not this style of dish"
          size="sm"
          variant="secondary"
          onPress={() => onSelectFeedback({ action: "dislike", reason: "dish_style" })}
          testID="dislike-dish-style"
        />
        <Button
          label="Just not today (snooze 24h)"
          size="sm"
          variant="ghost"
          onPress={() => onSelectFeedback({ action: "snooze" })}
          testID="dislike-snooze"
        />
        <Button
          label="Something else (hide this dish)"
          size="sm"
          variant="ghost"
          onPress={() => onSelectFeedback({ action: "dislike", reason: "general" })}
          testID="dislike-general"
        />
      </View>
    </View>
  );
}
