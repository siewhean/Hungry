import { StyleSheet, useWindowDimensions, View } from "react-native";

import { HOME_PRICE_STYLE } from "@/components/discover/home/homeLayout";
import { AccessibleImage, AppSymbol, AppText, PressableScale } from "@/components/ui";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { displayDishName } from "@/features/discover/displayDishName";
import { explainDishForPalate } from "@/lib/ai/tasteExplanation";
import { tasteTrust } from "@/lib/ai/tasteTrust";
import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { Bite } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail, UserProfile } from "@/types/domain";

interface TopPicksHeroCardProps {
  mealLabel: string;
  bites: readonly Bite[];
  dishById: ReadonlyMap<string, DishDetail>;
  reasonByDishId?: ReadonlyMap<string, string>;
  onOpenBite: (bite: Bite) => void;
  onRefreshPicks?: (shownIds: readonly string[]) => void;
}

function pickReason(dish: DishDetail | undefined, profile: UserProfile) {
  if (!dish) return;
  // The explainer also returns generic popularity copy. Only use a specific
  // shared flavour backed by a trusted vector.
  if (tasteTrust(dish) === "verified") {
    const explanation = explainDishForPalate(dish, profile);
    if (explanation.chips.length) return explanation.headline;
  }
  const needs = profile.dietaryPreferences;
  if (needs.length && needs.every((flag) => dish.dietaryFlags.includes(flag))) {
    return "Matches catalogue dietary tags";
  }
  if (profile.maxDishBudget && dish.price > 0 && dish.price <= profile.maxDishBudget) {
    return "Within your budget";
  }
  if (dish.reviewCount > 0 && dish.rating > 0 && dish.rating <= 5) {
    return `${dish.rating.toFixed(1)} from ${dish.reviewCount} ${dish.reviewCount === 1 ? "review" : "reviews"}`;
  }
}

// Home supplies the ranked, eligible rows. Never replace a pick just because
// another dish has a photo, or pad a sparse result to reach three.
export function TopPicksHeroCard({
  mealLabel,
  bites,
  dishById,
  reasonByDishId,
  onOpenBite,
  onRefreshPicks,
}: TopPicksHeroCardProps) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const profile = useProfileStore((state) => state.profile);
  const { width, fontScale } = useWindowDimensions();
  const stack = fontScale > 1.35;
  const photoSize = width < 360 ? 76 : 92;
  const picks = bites.slice(0, 3);
  if (!picks.length) return null;

  const title = picks.length === 1 ? "Your pick" : `Your top ${picks.length}`;
  return (
    <View
      testID="home-top-picks-hero"
      style={[
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: 1,
          paddingHorizontal: spacing[3],
          paddingTop: spacing[3],
        },
        componentCornerCurve,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[2] }}>
        <View style={{ flex: 1 }}>
          <AppText variant="h2" accessibilityRole="header">
            {title} for {mealLabel.toLowerCase()}
          </AppText>
          <AppText variant="bodySmall" tone="secondary">
            Within 1 km
          </AppText>
        </View>
        {onRefreshPicks ? (
          <PressableScale
            testID="top-picks-refresh"
            accessibilityRole="button"
            accessibilityLabel="Refresh meal picks within 1 km"
            haptic
            onPress={() => onRefreshPicks(picks.map((bite) => bite.dishId))}
            style={{
              minHeight: 44,
              minWidth: 44,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: palette.bgSoft,
              borderRadius: radii.pill,
            }}
          >
            <AppSymbol name="retry" size={20} color={palette.orangeText} />
          </PressableScale>
        ) : null}
      </View>
      {picks.map((bite, index) => {
        const dish = dishById.get(bite.dishId);
        const name = displayDishName(bite.dishName);
        const photo =
          sanitizeCatalogImageUrl(bite.photoUrl) ?? sanitizeCatalogImageUrl(dish?.imageUrl);
        const price = formatDishPrice({ price: bite.price, priceRange: dish?.priceRange ?? "" });
        const metres = bite.distanceMeters;
        const distance =
          metres !== undefined && Number.isFinite(metres) && metres >= 0
            ? `Within ${Math.max(1, Math.ceil(metres))} m`
            : undefined;
        const reason = reasonByDishId?.get(bite.dishId) ?? pickReason(dish, profile);
        const fallback = <AppSymbol name="noPhoto" size={28} color={palette.textSecondary} />;
        return (
          <PressableScale
            key={bite.dishId}
            testID={`top-picks-dish-${bite.dishId}`}
            accessibilityRole="button"
            accessibilityLabel={[
              `Pick ${index + 1} of ${picks.length}`,
              name,
              bite.venueName,
              price,
              distance,
              reason,
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityHint="Opens dish details"
            onPress={() => onOpenBite(bite)}
            style={{
              flexDirection: stack ? "column" : "row",
              alignItems: stack ? "stretch" : "center",
              gap: spacing[3],
              paddingVertical: spacing[3],
              borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
              borderColor: palette.border,
            }}
          >
            <View
              style={{
                width: stack ? "100%" : photoSize,
                height: stack ? photoSize * 1.5 : photoSize,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                borderRadius: radii.md,
                backgroundColor: palette.bgSoft,
              }}
            >
              {photo ? (
                <AccessibleImage
                  decorative
                  source={{ uri: photo }}
                  contentFit="cover"
                  fallback={fallback}
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                fallback
              )}
            </View>
            <View style={{ flex: stack ? undefined : 1, minWidth: 0, gap: spacing[0.5] }}>
              <AppText variant="bodyBold" style={{ fontWeight: "800" }}>
                {name}
              </AppText>
              <AppText variant="bodySmall" tone="secondary">
                {bite.venueName}
              </AppText>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "baseline",
                  flexWrap: "wrap",
                  columnGap: spacing[3],
                }}
              >
                <AppText variant="bodySmallBold" style={HOME_PRICE_STYLE}>
                  {price}
                </AppText>
                {distance ? (
                  <AppText variant="bodySmall" tone="secondary">
                    {distance}
                  </AppText>
                ) : null}
              </View>
              {reason ? (
                <AppText variant="bodySmallBold" style={{ color: palette.orangeText }}>
                  {reason}
                </AppText>
              ) : null}
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}
