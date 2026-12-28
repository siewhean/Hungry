import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { AnimatedSwitch, AppSymbol, AppText, GlassSurface } from "@/components/ui";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { askChoice } from "@/store/useChoiceSheetStore";
import { useHungryTheme } from "@/theme";

export type PortfolioEntryChoice = "public" | "private";

const FOLD_MS = 200;
const LABELS: Record<PortfolioEntryChoice, string> = { public: "Everyone", private: "Only me" };

type PortfolioProps = {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  visibility: PortfolioEntryChoice;
  onVisibilityChange: (visibility: PortfolioEntryChoice) => void;
};

type Props = {
  /** Left out where the Food Portfolio is off or no dish is picked: only "More detail" is left. */
  portfolio?: PortfolioProps;
  detailOpen: boolean;
  onToggleDetail: () => void;
  /** How many optional answers are given. */
  detailCount: number;
  /** The optional questions, shown while open. */
  children: ReactNode;
};

/**
 * The settings of a review in three short rows: who can see it, whether it goes in your Food
 * Portfolio, and the optional questions, folded. An Only me review is kept in the Food Portfolio
 * alone, so its switch stays on: turning it off would make the review public without saying so.
 */
export function ReviewSettingsCard({
  portfolio,
  detailOpen,
  onToggleDetail,
  detailCount,
  children,
}: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const divider = <View style={[styles.divider, { backgroundColor: palette.border }]} />;
  const row = { ...styles.row, gap: spacing[3] };
  const isPrivate = portfolio?.visibility === "private";

  const pickVisibility = async () => {
    if (!portfolio) return;
    const choice = await askChoice({
      title: "Who can see it",
      options: (["public", "private"] as const).map((id) => ({
        id,
        label: LABELS[id],
        selected: id === portfolio.visibility,
      })),
    });
    if (choice !== "public" && choice !== "private") return;
    portfolio.onVisibilityChange(choice);
    if (choice === "private" && !portfolio.enabled) portfolio.onToggle(true);
  };

  return (
    <GlassSurface
      testID="review-settings"
      variant="regular"
      borderRadius={radii.xl}
      contentStyle={{ paddingHorizontal: spacing[4], paddingVertical: spacing[1] }}
    >
      {portfolio ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Who can see it: ${LABELS[portfolio.visibility]}`}
            accessibilityHint="Choose Everyone or Only me"
            onPress={() => void pickVisibility()}
            style={({ pressed }) => [row, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppSymbol
              name={isPrivate ? "profilePrivate" : "language"}
              size={18}
              color={palette.accentText}
            />
            <AppText style={styles.label}>Who can see it</AppText>
            <AppText tone="secondary">{LABELS[portfolio.visibility]}</AppText>
            <AppSymbol name="chevronRight" size={16} color={palette.textMuted} />
          </Pressable>
          {divider}
          <View style={row}>
            <AppSymbol name="passport" size={18} color={palette.accentText} />
            <AppText style={styles.label}>Add to my Food Portfolio</AppText>
            <AnimatedSwitch
              value={portfolio.enabled || isPrivate}
              onValueChange={portfolio.onToggle}
              disabled={isPrivate}
              accessibilityLabel="Add to my Food Portfolio"
            />
          </View>
          {isPrivate ? (
            <AppText
              variant="micro"
              tone="secondary"
              accessibilityLiveRegion="polite"
              style={{ paddingBottom: spacing[3] }}
            >
              Only you can see it, in your Food Portfolio. It earns no points and gets no medal.
            </AppText>
          ) : null}
          {divider}
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="More detail, optional"
        accessibilityHint="How it tasted, and whether you recommend it"
        accessibilityState={{ expanded: detailOpen }}
        aria-expanded={detailOpen}
        onPress={onToggleDetail}
        style={({ pressed }) => [row, { opacity: pressed ? 0.7 : 1 }]}
      >
        <AppSymbol name="filters" size={18} color={palette.accentText} />
        <AppText style={styles.label}>More detail</AppText>
        <AppText tone="secondary">
          {detailCount > 0 ? `${detailCount} answered` : "Optional"}
        </AppText>
        <AppSymbol
          name={detailOpen ? "chevronUp" : "chevronDown"}
          size={16}
          color={palette.textMuted}
        />
      </Pressable>
      {detailOpen ? (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(FOLD_MS)}
          style={{ gap: spacing[4], paddingBottom: spacing[3], paddingTop: spacing[2] }}
        >
          {children}
        </Animated.View>
      ) : null}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", flexDirection: "row", minHeight: 48 },
  label: { flex: 1 },
  divider: { height: StyleSheet.hairlineWidth },
});
