import { useState } from "react";
import { LayoutAnimation, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";

import { TasteRadarChart } from "@/components/taste/TasteRadarChart";
import { AppSymbol, AppText } from "@/components/ui";
import { ChevronDown, ChevronUp, ThumbsDown, ThumbsUp } from "@/components/ui/appSymbolIcons";
import type { DishReason } from "@/features/detail/dishReason";
import { blendDinerTaste, type DinerTaste } from "@/features/detail/dishTasteSummary";
import {
  perceivedTasteAxes,
  perceivedTasteRows,
  perceivedTasteSentence,
} from "@/features/detail/perceivedTaste";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useHungryTheme } from "@/theme";
import type { TasteVector } from "@/types/domain";

const ZERO_VECTOR: TasteVector = { sweet: 0, spicy: 0, sour: 0, salty: 0, rich: 0, aromatic: 0 };

type Props = {
  /** The catalog estimate. Shown as the dashed shape only when `hasEstimate`. */
  dishVector: TasteVector;
  hasEstimate: boolean;
  /** The diner's own palate; undefined until they have taken the quiz. */
  palate?: TasteVector;
  /** Averages from diners who rated the taste, once 3+ did on an axis. */
  diners?: DinerTaste;
  onTakeQuiz: () => void;
  /** Whether verified catalog taste or eligible 3+ diner taste exists to plot the radar. */
  showTasteChart?: boolean;
  /** Optional fit verdict & feedback props for the unified Dish Detail card. */
  reason?: DishReason | null;
  liked?: boolean;
  disliked?: boolean;
  onLike?: () => void;
  onDislike?: () => void;
  /** When true, the flavour radar starts collapsed behind an inline disclosure row. */
  collapsibleRadar?: boolean;
};

/**
 * Unified Taste & Fit card for the dish page ("Why it suits you" + "How it tastes to you").
 * Supports standalone radar mode when feedback handlers are omitted, and compact collapsible
 * radar mode (Option B) when rendered as the single Taste & Fit card on DishDetailScreenV2.
 */
export function DishTasteCard({
  dishVector,
  hasEstimate,
  palate,
  diners,
  onTakeQuiz,
  showTasteChart = true,
  reason,
  liked = false,
  disliked = false,
  onLike,
  onDislike,
  collapsibleRadar = false,
}: Props) {
  const { colorScheme, componentCornerCurve, componentRadii, palette, radii, spacing } =
    useHungryTheme();
  const { width } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [radarExpanded, setRadarExpanded] = useState(false);

  // Where diners rated, their average is the dish's standard level; the estimate fills the rest.
  // With no usable estimate the placeholder vector is never shown as fact: axes diners did not
  // rate sit at 0.
  const estimate: TasteVector = hasEstimate ? dishVector : ZERO_VECTOR;
  const standardVector = blendDinerTaste(estimate, diners);
  const axes = perceivedTasteAxes(standardVector, palate).map((axis) => ({
    ...axis,
    // The dashed shape keeps the catalog estimate; the solid one is what diners said.
    standard: estimate[axis.key] ?? 0,
    ...(diners?.levels[axis.key] !== undefined ? { diners: diners.levels[axis.key] } : {}),
  }));
  const rows = perceivedTasteRows(standardVector, palate);
  const unified = Boolean(onLike && onDislike);
  const showRadarContent = showTasteChart && (!collapsibleRadar || radarExpanded);

  const renderQuizCta = () => (
    <View style={{ alignItems: "center", gap: spacing[0.5] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Take the taste quiz"
        accessibilityHint="See how it tastes to you"
        onPress={onTakeQuiz}
        style={{ alignItems: "center", minHeight: 44, justifyContent: "center" }}
      >
        <AppText variant="bodySmallBold" tone="accent" style={{ textAlign: "center" }}>
          Take the taste quiz
        </AppText>
      </Pressable>
      <AppText variant="micro" tone="muted" style={{ textAlign: "center" }}>
        See how it tastes to you
      </AppText>
    </View>
  );

  const renderRadar = () => (
    <View style={{ gap: spacing[3] }}>
      <TasteRadarChart
        axes={axes}
        dinerCount={diners?.raters}
        showEstimate={hasEstimate}
        typicalTasteLabel="Verified taste"
        size={Math.min(width - spacing[4] * 4, 300)}
      />
      {palate
        ? rows
            .filter((row) => row.direction !== "same")
            .slice(0, 2)
            .map((row) => (
              <AppText key={row.key} variant="bodySmall" tone="secondary">
                {perceivedTasteSentence(row)}
              </AppText>
            ))
        : !collapsibleRadar
          ? renderQuizCta()
          : null}
    </View>
  );

  if (!unified) {
    return (
      <View style={{ gap: spacing[3] }}>
        <AppText variant="h2">{palate ? "How it tastes to you" : "How it tastes"}</AppText>
        <View
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderRadius: componentRadii.card,
            borderWidth: 1,
            gap: spacing[4],
            padding: spacing[4],
          }}
        >
          {showTasteChart ? renderRadar() : null}
        </View>
      </View>
    );
  }

  const warning = reason?.kind === "avoid";
  const personal = reason?.kind === "personal";
  const showMiniBars = Boolean(
    reason && reason.tastes.length > 0 && !(showTasteChart && (!collapsibleRadar || radarExpanded)),
  );
  const buttons = [
    {
      id: "like",
      label: liked ? "Liked" : "Sounds good",
      symbol: "hand.thumbsup",
      fallback: ThumbsUp,
      active: liked,
      background: palette.orangeControl,
      foreground: palette.textOnOrange,
      onPress: onLike!,
    },
    {
      id: "dislike",
      label: disliked ? "Disliked (undo)" : "Not for me",
      symbol: "hand.thumbsdown",
      fallback: ThumbsDown,
      active: disliked,
      background: palette.text,
      foreground: palette.surface,
      onPress: onDislike!,
    },
  ] as const;

  const toggleRadar = () => {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setRadarExpanded((open) => !open);
  };

  return (
    <View
      testID={reason ? "dish-palate-recommendation" : "dish-preference-question"}
      style={[
        {
          backgroundColor: !personal
            ? palette.bgSoft
            : colorScheme === "dark"
              ? palette.surfaceRaised
              : palette.orangeLight,
          borderColor: personal ? palette.orangeControl : palette.border,
          borderRadius: radii.xl,
          borderWidth: StyleSheet.hairlineWidth,
          gap: spacing[3],
          padding: spacing[4],
        },
        componentCornerCurve,
      ]}
    >
      <View style={{ gap: spacing[1] }}>
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          {reason ? (
            <AppSymbol
              name="tasteFingerprint"
              size={18}
              color={warning ? palette.textMuted : palette.orange}
            />
          ) : null}
          <AppText variant={reason ? "h3" : "bodySmallBold"} style={{ flex: 1 }}>
            {reason ? reason.title : "Is this your kind of dish?"}
          </AppText>
          {reason?.matchPercent !== undefined ? (
            <AppText
              variant="bodySmall"
              style={{
                color: warning ? palette.textSecondary : palette.orangeText,
                fontWeight: "800",
              }}
            >
              {`${reason.matchPercent}% match`}
            </AppText>
          ) : null}
        </View>
        {reason?.body ? (
          <AppText variant="bodySmall" tone="secondary">
            {reason.body}
          </AppText>
        ) : null}
      </View>

      {showMiniBars && reason ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}>
          {reason.tastes.map((taste) => (
            <View key={taste.label} style={{ flexGrow: 1, gap: spacing[1], minWidth: 80 }}>
              <AppText variant="bodySmallBold" numberOfLines={1}>
                {taste.label}
              </AppText>
              <View
                style={{
                  backgroundColor: palette.surface,
                  borderRadius: radii.pill,
                  height: 4,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    backgroundColor: warning ? palette.textMuted : palette.orangeControl,
                    borderRadius: radii.pill,
                    height: "100%",
                    width: `${Math.round(taste.fill * 100)}%`,
                  }}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {showTasteChart ? (
        <View
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderRadius: componentRadii.card,
            borderWidth: StyleSheet.hairlineWidth,
            gap: spacing[3],
            paddingHorizontal: spacing[3],
            paddingVertical: collapsibleRadar ? spacing[1] : spacing[3],
          }}
        >
          {collapsibleRadar ? (
            <Pressable
              testID="dish-taste-radar-toggle"
              accessibilityRole="button"
              accessibilityState={{ expanded: radarExpanded }}
              accessibilityLabel={palate ? "How it tastes to you" : "How it tastes"}
              accessibilityHint={radarExpanded ? "Hides flavour radar" : "Shows flavour radar"}
              onPress={toggleRadar}
              style={{
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
                minHeight: 44,
              }}
            >
              <AppText variant="bodySmallBold">
                {palate ? "How it tastes to you" : "How it tastes"}
              </AppText>
              <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
                <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                  {radarExpanded ? "Hide radar" : "Flavour radar"}
                </AppText>
                <AppSymbol
                  name={radarExpanded ? "chevron.up" : "chevron.down"}
                  fallback={radarExpanded ? ChevronUp : ChevronDown}
                  size={15}
                  color={palette.textSecondary}
                />
              </View>
            </Pressable>
          ) : null}

          {showRadarContent ? (
            <View style={{ paddingBottom: collapsibleRadar ? spacing[2] : 0 }}>
              {renderRadar()}
            </View>
          ) : null}

          {!palate && collapsibleRadar ? (
            <View style={{ paddingBottom: spacing[2] }}>{renderQuizCta()}</View>
          ) : null}
        </View>
      ) : null}

      <View style={{ flexDirection: "row", gap: spacing[2] }}>
        {buttons.map((button) => {
          const color = button.active ? button.foreground : palette.text;
          return (
            <Pressable
              key={button.id}
              testID={`dish-feedback-${button.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: button.active }}
              onPress={button.onPress}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: button.active ? button.background : palette.surface,
                borderColor: button.active ? button.background : palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                flex: 1,
                flexDirection: "row",
                gap: spacing[1],
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed ? 0.85 : 1,
                paddingHorizontal: spacing[1],
              })}
            >
              <AppSymbol name={button.symbol} fallback={button.fallback} size={14} color={color} />
              <AppText variant="micro" numberOfLines={1} style={{ color, fontWeight: "700" }}>
                {button.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {reason?.note ? (
        <AppText variant="micro" tone="secondary">
          {reason.note}
        </AppText>
      ) : null}
    </View>
  );
}
