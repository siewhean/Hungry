import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { DiscoverBiteImage } from "@/components/discover/home/DiscoverImages";
import { HOME_PRICE_STYLE } from "@/components/discover/home/homeLayout";
import { AppSymbol, AppText, Badge, Button, PressableScale } from "@/components/ui";
import { MunchyEquippedAvatar } from "@/features/paywall/MunchyMascot";
import { explainDishForPalate } from "@/lib/ai/tasteExplanation";
import type { Bite } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";

interface TopPicksHeroCardProps {
  mealLabel: string;
  bites: readonly Bite[];
  dishById: ReadonlyMap<string, DishDetail>;
  onOpenBite: (bite: Bite) => void;
  onDirections: (bite: Bite) => void;
  onSwipeMore: () => void;
}

function formatDistanceLabel(distanceMeters?: number): string | null {
  if (
    typeof distanceMeters !== "number" ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters <= 0
  ) {
    return null;
  }
  return distanceMeters < 1000
    ? `${Math.round(distanceMeters)} m`
    : `${(distanceMeters / 1000).toFixed(1)} km`;
}

/**
 * Direct above-the-fold decision card on Home:
 * surfaces the #1 pick + 2 runner-ups, why it fits your Taste Palette in plain English,
 * 1-tap Directions, and in-place Swap so hungry users do not have to keep searching.
 */
export function TopPicksHeroCard({
  mealLabel,
  bites,
  dishById,
  onOpenBite,
  onDirections,
  onSwipeMore,
}: TopPicksHeroCardProps) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const profile = useProfileStore((state) => state.profile);
  const [heroOffset, setHeroOffset] = useState(0);

  const orderedPicks = useMemo(() => {
    if (bites.length === 0) return [];
    const safeOffset = heroOffset % bites.length;
    return [...bites.slice(safeOffset), ...bites.slice(0, safeOffset)].slice(0, 3);
  }, [bites, heroOffset]);

  if (orderedPicks.length === 0) return null;

  const hero = orderedPicks[0];
  const runners = orderedPicks.slice(1, 3);
  const heroDish = dishById.get(hero.dishId);
  const heroDistance = formatDistanceLabel(hero.distanceMeters);
  const explanation = explainDishForPalate(
    heroDish ?? {
      tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
      tasteConfidence: 0,
      rating: hero.rating,
    },
    profile,
  );

  return (
    <View
      testID="home-top-picks-hero"
      style={[
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: 1,
          gap: spacing[3],
          padding: spacing[3],
        },
        componentCornerCurve,
      ]}
    >
      <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
        <View style={{ alignItems: "center", flexDirection: "row", flex: 1, gap: spacing[2] }}>
          <MunchyEquippedAvatar size={40} mood="yummy" interactive={false} />
          <View style={{ flex: 1 }}>
            <AppText variant="h3">Your Top 3 for {mealLabel}</AppText>
            <AppText numberOfLines={1} tone="secondary" variant="micro">
              Picked for your taste palette — tap & go
            </AppText>
          </View>
        </View>
        <PressableScale
          onPress={onSwipeMore}
          hitSlop={8}
          accessibilityRole="button"
          style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[1] }}
        >
          <AppText variant="bodySmallBold" style={{ color: palette.orangeText }}>
            Swipe more
          </AppText>
        </PressableScale>
      </View>

      <PressableScale
        onPress={() => onOpenBite(hero)}
        accessibilityRole="button"
        accessibilityLabel={`${hero.dishName} at ${hero.venueName}`}
        style={{
          backgroundColor: palette.bgSoft,
          borderRadius: radii.lg,
          overflow: "hidden",
        }}
      >
        <View style={{ height: 156, width: "100%", overflow: "hidden" }}>
          <DiscoverBiteImage bite={hero} height={156} />
        </View>
        <View style={{ gap: spacing[1.5], padding: spacing[3] }}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: spacing[1.5],
              flexWrap: "wrap",
            }}
          >
            <Badge label={explanation.headline} tone="amber" />
            {explanation.matchPercent !== null ? (
              <Badge label={`${explanation.matchPercent}% match`} tone="success" />
            ) : null}
            {explanation.chips.slice(0, 1).map((chip) => (
              <Badge key={chip} label={chip} tone="neutral" />
            ))}
          </View>
          <View
            style={{
              alignItems: "baseline",
              flexDirection: "row",
              justifyContent: "space-between",
              gap: spacing[2],
            }}
          >
            <AppText numberOfLines={1} style={{ flex: 1 }} variant="h3">
              {hero.dishName}
            </AppText>
            {hero.price > 0 ? (
              <AppText style={[HOME_PRICE_STYLE, { color: palette.text }]} variant="bodySmallBold">
                S${hero.price.toFixed(2)}
              </AppText>
            ) : null}
          </View>
          <AppText numberOfLines={1} tone="secondary" variant="bodySmall">
            {hero.venueName}
            {heroDistance ? ` · ${heroDistance}` : ""}
          </AppText>
        </View>
      </PressableScale>

      <View style={{ flexDirection: "row", gap: spacing[2] }}>
        <Button
          label="Directions"
          leftIcon={<AppSymbol color={palette.textOnPrimary} name="location" size={16} />}
          onPress={() => onDirections(hero)}
          size="sm"
          style={{ flex: 1 }}
          testID="top-picks-directions"
        />
        {bites.length > 1 ? (
          <Button
            label="Swap pick"
            onPress={() => setHeroOffset((prev) => (prev + 1) % bites.length)}
            size="sm"
            testID="top-picks-swap"
            variant="secondary"
          />
        ) : null}
      </View>

      {runners.length > 0 ? (
        <View style={{ gap: spacing[1.5] }}>
          {runners.map((bite, index) => {
            const dish = dishById.get(bite.dishId);
            const why = explainDishForPalate(
              dish ?? {
                tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
                tasteConfidence: 0,
                rating: bite.rating,
              },
              profile,
            );
            return (
              <PressableScale
                key={bite.dishId}
                onPress={() => onOpenBite(bite)}
                accessibilityRole="button"
                style={{
                  alignItems: "center",
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.md,
                  flexDirection: "row",
                  gap: spacing[2.5],
                  paddingHorizontal: spacing[3],
                  paddingVertical: spacing[2],
                }}
              >
                <AppText
                  style={{ color: palette.orangeText, fontWeight: "800" }}
                  variant="bodySmallBold"
                >
                  #{index + 2}
                </AppText>
                <View style={{ flex: 1 }}>
                  <AppText numberOfLines={1} variant="bodySmallBold">
                    {bite.dishName}
                  </AppText>
                  <AppText numberOfLines={1} tone="secondary" variant="micro">
                    {why.headline} · {bite.venueName}
                  </AppText>
                </View>
                {bite.price > 0 ? (
                  <AppText style={[HOME_PRICE_STYLE, { color: palette.textMuted }]} variant="micro">
                    S${bite.price.toFixed(2)}
                  </AppText>
                ) : null}
              </PressableScale>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
