import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import * as Haptics from "@/lib/haptics";

import { HOME_PRICE_STYLE } from "@/components/discover/home/homeLayout";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Badge,
  Button,
  PressableScale,
} from "@/components/ui";
import { preferMainMealsForSlot } from "@/features/discover/dishCourse";
import { getCurrentMealSlot, matchesMealSlot, type MealSlot } from "@/features/discover/mealTime";
import { MunchyEquippedAvatar } from "@/features/paywall/MunchyMascot";
import { explainDishForPalate } from "@/lib/ai/tasteExplanation";
import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { Bite } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";

interface TopPicksHeroCardProps {
  mealLabel: string;
  mealSlot?: MealSlot;
  openStateByVenueId?: ReadonlyMap<string, "open" | "unknown" | "closed">;
  bites: readonly Bite[];
  dishById: ReadonlyMap<string, DishDetail>;
  onOpenBite: (bite: Bite) => void;
  onDirections: (bite: Bite) => void;
  onSwipeMore: () => void;
  onRefreshPicks?: (shownIds: readonly string[]) => void;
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

function resolveBitePhoto(
  bite: Bite,
  dishById: ReadonlyMap<string, DishDetail>,
): string | undefined {
  const url =
    sanitizeCatalogImageUrl(bite.photoUrl) ??
    sanitizeCatalogImageUrl(dishById.get(bite.dishId)?.imageUrl);
  return url && url.trim().length > 0 ? url : undefined;
}

/**
 * Direct above-the-fold decision card on Home:
 * surfaces the #1 pick + 2 runner-ups, why it fits your Taste Palette in plain English,
 * 1-tap Directions, and in-place Swap so hungry users do not have to keep searching.
 */
export function TopPicksHeroCard({
  mealLabel,
  mealSlot,
  openStateByVenueId,
  bites,
  dishById,
  onOpenBite,
  onDirections,
  onSwipeMore,
  onRefreshPicks,
}: TopPicksHeroCardProps) {
  const { componentCornerCurve, componentRadii, palette, radii, spacing } = useHungryTheme();
  const profile = useProfileStore((state) => state.profile);
  const [heroOffset, setHeroOffset] = useState(0);
  const activeSlot = mealSlot ?? getCurrentMealSlot();
  const bitesKey = useMemo(() => bites.map((b) => b.dishId).join("|"), [bites]);

  useEffect(() => {
    setHeroOffset(0);
  }, [bitesKey]);

  const photoOrderedBites = useMemo(() => {
    if (bites.length === 0) return [];
    const openOrUnknown = openStateByVenueId
      ? bites.filter((b) => openStateByVenueId.get(b.venueId) !== "closed")
      : bites;
    const openPool = openOrUnknown.length >= 3 ? openOrUnknown : bites;
    const mealMains = preferMainMealsForSlot(openPool, dishById, activeSlot, 3);
    const slotMatched = mealMains.filter((b) =>
      matchesMealSlot(b, dishById.get(b.dishId), activeSlot),
    );
    const orderedPool = slotMatched.length >= 3 ? slotMatched : mealMains;

    const withPhoto: Bite[] = [];
    const withoutPhoto: Bite[] = [];
    for (const bite of orderedPool) {
      if (resolveBitePhoto(bite, dishById)) {
        withPhoto.push(bite);
      } else {
        withoutPhoto.push(bite);
      }
    }
    return [...withPhoto, ...withoutPhoto];
  }, [activeSlot, bites, dishById, openStateByVenueId]);

  const orderedPicks = useMemo(() => {
    if (photoOrderedBites.length === 0) return [];
    const safeOffset = heroOffset % photoOrderedBites.length;
    return [
      ...photoOrderedBites.slice(safeOffset),
      ...photoOrderedBites.slice(0, safeOffset),
    ].slice(0, 3);
  }, [heroOffset, photoOrderedBites]);

  if (orderedPicks.length === 0) return null;

  const hero = orderedPicks[0];
  const runners = orderedPicks.slice(1, 3);
  const heroDish = dishById.get(hero.dishId);
  const heroPhoto = resolveBitePhoto(hero, dishById);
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
          <MunchyEquippedAvatar size={56} mood="yummy" interactive={false} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="h3">
              Your Top {orderedPicks.length} for {mealLabel}
            </AppText>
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
          borderColor: palette.border,
          borderRadius: componentRadii.card,
          borderWidth: 1,
          overflow: "hidden",
          width: "100%",
        }}
      >
        <View
          style={{
            height: 184,
            width: "100%",
            overflow: "hidden",
            position: "relative",
            backgroundColor: palette.orangeLight,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {heroPhoto ? (
            <AccessibleImage
              source={{ uri: heroPhoto }}
              contentFit="cover"
              style={{ width: "100%", height: "100%" }}
              decorative
            />
          ) : (
            <View style={{ alignItems: "center", gap: spacing[1] }}>
              <AppSymbol name="noPhoto" size={32} color={palette.orangeText} />
              <AppText variant="micro" style={{ color: palette.orangeText }}>
                Photo coming soon
              </AppText>
            </View>
          )}
          <View
            style={{
              position: "absolute",
              top: spacing[2.5],
              left: spacing[2.5],
              backgroundColor: palette.orangeControl,
              borderRadius: radii.pill,
              paddingHorizontal: spacing[2.5],
              paddingVertical: spacing[1],
            }}
          >
            <AppText variant="micro" style={{ color: palette.textOnPrimary, fontWeight: "800" }}>
              #1 Pick
            </AppText>
          </View>
          {hero.price > 0 ? (
            <View
              style={{
                position: "absolute",
                top: spacing[2.5],
                right: spacing[2.5],
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderWidth: 1,
                borderRadius: radii.pill,
                paddingHorizontal: spacing[2.5],
                paddingVertical: spacing[1],
              }}
            >
              <AppText style={[HOME_PRICE_STYLE, { color: palette.text }]} variant="micro">
                S${hero.price.toFixed(2)}
              </AppText>
            </View>
          ) : null}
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
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
              gap: spacing[2],
            }}
          >
            <AppText numberOfLines={2} style={{ flex: 1, minWidth: 0 }} variant="h3">
              {hero.dishName}
            </AppText>
            {hero.rating > 0 ? (
              <View style={{ alignItems: "center", flexDirection: "row", gap: 3 }}>
                <AppSymbol name="rating" size={14} color={palette.ratingStar} />
                <AppText variant="bodySmallBold">{` ${hero.rating.toFixed(1)}`}</AppText>
              </View>
            ) : null}
          </View>
          <AppText numberOfLines={1} tone="secondary" variant="bodySmall">
            {hero.venueName}
            {heroDistance ? ` · ${heroDistance}` : ""}
          </AppText>
        </View>
      </PressableScale>

      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2], width: "100%" }}>
        <Button
          fullWidth={false}
          label="Directions"
          leftIcon={<AppSymbol color={palette.textOnPrimary} name="location" size={16} />}
          onPress={() => onDirections(hero)}
          size="md"
          style={{ flex: 1, minWidth: 0 }}
          testID="top-picks-directions"
        />
        {photoOrderedBites.length > 1 || onRefreshPicks ? (
          <Button
            fullWidth={false}
            label="Refresh picks"
            leftIcon={<AppSymbol color={palette.text} name="retry" size={15} />}
            onPress={() => {
              void Haptics.selectionAsync();
              const currentIds = orderedPicks.map((bite) => bite.dishId);
              if (photoOrderedBites.length > 3) {
                const step = Math.min(3, photoOrderedBites.length - 1);
                setHeroOffset((prev) => (prev + step) % photoOrderedBites.length);
              }
              onRefreshPicks?.(currentIds);
            }}
            size="md"
            style={{ flexShrink: 0 }}
            testID="top-picks-swap"
            variant="secondary"
          />
        ) : null}
      </View>

      {runners.length > 0 ? (
        <View style={{ gap: spacing[1.5] }}>
          {runners.map((bite, index) => {
            const dish = dishById.get(bite.dishId);
            const thumbPhoto = resolveBitePhoto(bite, dishById);
            const why = explainDishForPalate(
              dish ?? {
                tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
                tasteConfidence: 0,
                rating: bite.rating,
              },
              profile,
            );
            return (
              <View
                key={bite.dishId}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.bgSoft,
                  borderColor: palette.border,
                  borderRadius: radii.md,
                  borderWidth: 1,
                  flexDirection: "row",
                  gap: spacing[2.5],
                  padding: spacing[2],
                }}
              >
                <PressableScale
                  onPress={() => onOpenBite(bite)}
                  accessibilityRole="button"
                  accessibilityLabel={`#${index + 2} ${bite.dishName} at ${bite.venueName}`}
                  style={{
                    alignItems: "center",
                    flex: 1,
                    flexDirection: "row",
                    gap: spacing[2.5],
                    minWidth: 0,
                  }}
                >
                  <View
                    style={{
                      alignItems: "center",
                      backgroundColor: palette.orangeLight,
                      borderRadius: radii.md,
                      height: 56,
                      justifyContent: "center",
                      overflow: "hidden",
                      width: 56,
                    }}
                  >
                    {thumbPhoto ? (
                      <AccessibleImage
                        source={{ uri: thumbPhoto }}
                        contentFit="cover"
                        style={{ width: "100%", height: "100%" }}
                        decorative
                      />
                    ) : (
                      <AppSymbol name="noPhoto" size={20} color={palette.orangeText} />
                    )}
                  </View>
                  <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <AppText numberOfLines={1} variant="bodySmallBold">
                      <AppText style={{ color: palette.orangeText }} variant="bodySmallBold">
                        #{index + 2}{" "}
                      </AppText>
                      {bite.dishName}
                    </AppText>
                    <AppText numberOfLines={1} tone="secondary" variant="micro">
                      {bite.venueName}
                      {bite.price > 0 ? ` · S$${bite.price.toFixed(2)}` : ""}
                    </AppText>
                    <AppText
                      numberOfLines={1}
                      style={{ color: palette.orangeText }}
                      variant="micro"
                    >
                      {why.headline}
                    </AppText>
                  </View>
                </PressableScale>
                <PressableScale
                  onPress={() => onDirections(bite)}
                  accessibilityRole="button"
                  accessibilityLabel={`Directions to ${bite.dishName}`}
                  hitSlop={4}
                  style={{
                    alignItems: "center",
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                    borderRadius: radii.pill,
                    borderWidth: 1,
                    height: 44,
                    justifyContent: "center",
                    width: 44,
                  }}
                >
                  <AppSymbol color={palette.orangeText} name="location" size={18} />
                </PressableScale>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
