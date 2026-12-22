import { StyleSheet, View } from "react-native";

import {
  AnimatedSwitch,
  AppSymbol,
  AppText,
  GlassSurface,
  SegmentedPillControl,
} from "@/components/ui";
import { dishTypeWords, entryName } from "@/features/foodPortfolio/portfolioEntryActions";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";

/** Dishes a portfolio needs before its picks show as a label on reviews. */
export const PORTFOLIO_LABEL_MIN_DISHES = 5;

export type PortfolioEntryChoice = "public" | "private";

type Props = {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  /** A portfolio entry is a post, so it needs a photo. */
  hasPhoto: boolean;
  visibility: PortfolioEntryChoice;
  onVisibilityChange: (visibility: PortfolioEntryChoice) => void;
  /** The dish's type ("chicken rice"); without one the dish cannot be a best. */
  foodType?: string;
  makeBest: boolean;
  onMakeBestChange: (makeBest: boolean) => void;
  /** Your current best of this dish type, which this entry would replace. */
  currentBest?: Pick<Bite, "dishName" | "venueName"> | null;
};

/** What the best switch says it does: the dish it replaces, or that it is the first. */
export function bestSwitchDescription(
  foodType: string,
  currentBest?: Pick<Bite, "dishName" | "venueName"> | null,
): string {
  return currentBest
    ? `Replaces ${entryName(currentBest)}, which stays in your diary.`
    : `Your first best ${dishTypeWords(foodType)}.`;
}

function portfolioDestinationSummary({
  enabled,
  visibility,
  hasPhoto,
}: {
  enabled: boolean;
  visibility: PortfolioEntryChoice;
  hasPhoto: boolean;
}): string {
  if (!enabled) return "Posts as a public review only.";
  if (visibility === "private") {
    return hasPhoto
      ? "Private diary entry on your Profile only."
      : "Add a photo above to save a private diary entry.";
  }
  return hasPhoto
    ? "Posts to Reviews & your Food Portfolio."
    : "Posts to Reviews · add a photo to save in Portfolio.";
}

/**
 * Food Portfolio & visibility card in the Post composer: lets diners save the dish
 * to their diary, choose Public vs Only me, and optionally crown it their #1 best
 * for that dish type.
 */
export function ReviewPortfolioSection({
  enabled,
  onToggle,
  hasPhoto,
  visibility,
  onVisibilityChange,
  foodType,
  makeBest,
  onMakeBestChange,
  currentBest,
}: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const canBeBest = Boolean(foodType?.trim()) && visibility === "public";
  const summary = portfolioDestinationSummary({ enabled, visibility, hasPhoto });

  return (
    <GlassSurface
      testID="review-portfolio-section"
      variant="regular"
      borderRadius={radii.xl}
      contentStyle={{ padding: spacing[4], gap: spacing[3] }}
    >
      <View style={styles.headerRow}>
        <View
          style={[styles.iconBadge, { backgroundColor: palette.bgSoft, borderRadius: radii.md }]}
        >
          <AppSymbol name="passport" size={18} color={palette.accentText} />
        </View>
        <View style={styles.headerCopy}>
          <AppText variant="bodyBold">Add to my Food Portfolio</AppText>
          <AppText variant="micro" tone="secondary" accessibilityLiveRegion="polite">
            {summary}
          </AppText>
        </View>
        <AnimatedSwitch
          value={enabled}
          onValueChange={onToggle}
          accessibilityLabel="Add to my Food Portfolio"
        />
      </View>

      {enabled ? (
        <View style={{ gap: spacing[3] }}>
          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          <View style={{ gap: spacing[2] }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[2] }}>
              <AppSymbol
                name={visibility === "private" ? "profilePrivate" : "profilePublic"}
                size={16}
                color={palette.textSecondary}
              />
              <AppText variant="bodySmallBold">Who can see it</AppText>
            </View>
            <SegmentedPillControl
              testID="review-portfolio-visibility"
              glass
              options={[
                { value: "public", label: "Public", accessibilityLabel: "Public" },
                { value: "private", label: "Only me", accessibilityLabel: "Only me" },
              ]}
              value={visibility}
              onChange={onVisibilityChange}
            />
            <AppText variant="micro" tone="secondary" accessibilityLiveRegion="polite">
              {visibility === "private"
                ? "Only you see it. It earns no points and can't be one of your bests."
                : "Visible on Reviews and your public Food Portfolio."}
            </AppText>
          </View>

          {canBeBest && foodType ? (
            <>
              <View style={[styles.divider, { backgroundColor: palette.border }]} />
              <View style={styles.bestRow}>
                <View
                  style={[
                    styles.iconBadge,
                    { backgroundColor: palette.bgSoft, borderRadius: radii.md },
                  ]}
                >
                  <AppSymbol name="topRank" size={18} color={palette.accentText} />
                </View>
                <View style={styles.headerCopy}>
                  <AppText variant="bodyBold">
                    {`Make this my best ${dishTypeWords(foodType)}`}
                  </AppText>
                  <AppText variant="micro" tone="secondary">
                    {bestSwitchDescription(foodType, currentBest)}
                  </AppText>
                </View>
                <AnimatedSwitch
                  value={makeBest}
                  onValueChange={onMakeBestChange}
                  accessibilityLabel={`Make this my best ${dishTypeWords(foodType)}`}
                />
              </View>
            </>
          ) : null}

          <AppText variant="micro" tone="muted">
            {`Add ${PORTFOLIO_LABEL_MIN_DISHES} public dishes to unlock your taste label on reviews.`}
          </AppText>
        </View>
      ) : null}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 44,
  },
  bestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 44,
  },
  iconBadge: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  photoCue: {
    flexDirection: "row",
    alignItems: "center",
  },
  addPhotoPill: {
    minHeight: 34,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
