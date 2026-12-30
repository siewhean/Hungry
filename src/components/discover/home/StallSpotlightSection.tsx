import { LinearGradient } from "expo-linear-gradient";
import { useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { HOME_PRICE_STYLE, railSnapProps } from "@/components/discover/home/homeLayout";
import { StallLogoMark } from "@/components/stall/StallLogoMark";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  PressableScale,
  RailScrollView,
} from "@/components/ui";
import { formatDishPrice } from "@/features/detail/dishPrice";
import {
  getVerifiedDishPhotoUrl,
  type StallSpotlightItem,
} from "@/features/discover/stallSpotlight";
import { useHungryTheme } from "@/theme";
import type { DishDetail, VenueSummary } from "@/types/domain";
import { RatingStar } from "@/components/ui/RatingStar";

const CARD_HEIGHT_RATIO = 1.23;
const VISIBLE_DISHES = 3;
const CARD_BORDER = 1;

interface StallSpotlightCardProps {
  item: StallSpotlightItem;
  onPhotoError: (url: string) => void;
  cardWidth: number;
  onOpenDish: (dish: DishDetail, venue: VenueSummary) => void;
  onOpenVenue: (item: StallSpotlightItem) => void;
  onPrefetchVenue?: (item: StallSpotlightItem) => void;
}

export function StallSpotlightCard({
  item,
  onPhotoError,
  cardWidth,
  onOpenDish,
  onOpenVenue,
  onPrefetchVenue,
}: StallSpotlightCardProps) {
  const { palette, radii, shadows, spacing } = useHungryTheme();

  const { fontScale } = useWindowDimensions();
  const contentWidth = cardWidth - CARD_BORDER * 2;
  // One leading inset, three full tiles and gaps, then a glimpse of the next dish.
  const tileGap = spacing[2];
  const tileWidth = Math.floor((contentWidth - spacing[3] - spacing[4]) / VISIBLE_DISHES - tileGap);
  const heroUrl = item.heroImageUrl;
  const heroName = item.isVenueCover ? item.venue.name : item.heroDish.name;
  const price = item.isVenueCover ? undefined : formatDishPrice(item.heroDish);
  const heroPrice = price === "Price not listed" ? undefined : price;
  const rating = item.rating && item.reviewCount > 0 ? item.rating.toFixed(1) : undefined;
  const venueLabel = [
    `View ${item.venue.name}`,
    item.locationLabel,
    rating && `${rating} out of 5, ${item.reviewCount} reviews`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <View
      testID={`stall-spotlight-card-${item.id}`}
      style={[
        shadows.card,
        {
          backgroundColor: palette.surface,
          borderRadius: radii.xl,
          width: cardWidth,
          minHeight: Math.round(cardWidth * CARD_HEIGHT_RATIO),
        },
      ]}
    >
      <View
        style={{
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: CARD_BORDER,
          flex: 1,
          overflow: "hidden",
        }}
      >
        <PressableScale
          testID={`stall-spotlight-header-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={venueLabel}
          onPressIn={() => onPrefetchVenue?.(item)}
          onPress={() => onOpenVenue(item)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing[2.5],
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[3],
            backgroundColor: palette.bgSoft,
            borderBottomWidth: 1,
            borderBottomColor: palette.border,
          }}
        >
          <StallLogoMark
            logoUrl={item.venue.logoUrl}
            name={item.venue.name}
            size={46}
            borderWidth={1.5}
            style={{ borderRadius: radii.md }}
          />
          <View style={{ flex: 1, gap: spacing[0.5] }}>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                columnGap: spacing[2],
              }}
            >
              <AppText variant="bodyBold" style={{ color: palette.text, maxWidth: "100%" }}>
                {item.venue.name}
              </AppText>
              {rating ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[1] }}>
                  <RatingStar size={12} />
                  <AppText variant="micro" style={{ color: palette.text, fontWeight: "700" }}>
                    {rating}
                  </AppText>
                  <AppText variant="micro" tone="secondary">
                    ({item.reviewCount})
                  </AppText>
                </View>
              ) : null}
            </View>
            {item.locationLabel ? (
              <AppText variant="micro" tone="secondary">
                {item.locationLabel}
              </AppText>
            ) : null}
          </View>
          <AppSymbol name="chevronRight" size={16} color={palette.textMuted} />
        </PressableScale>

        <PressableScale
          testID={`stall-spotlight-hero-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={[`Open ${item.venue.name}`, !item.isVenueCover && heroName, heroPrice]
            .filter(Boolean)
            .join(", ")}
          onPressIn={() => onPrefetchVenue?.(item)}
          onPress={() => onOpenVenue(item)}
          style={{
            minHeight: Math.round(cardWidth * 0.4),
            // Keep food visible above the scrim even when a scaled title wraps.
            paddingTop: Math.round(cardWidth * 0.2),
            flexGrow: 1,
            justifyContent: "flex-end",
            backgroundColor: palette.surfaceRaised,
          }}
        >
          {heroUrl ? (
            <AccessibleImage
              key={heroUrl}
              source={{ uri: heroUrl }}
              onError={() => onPhotoError(heroUrl)}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={150}
              decorative
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {/* The gradient grows with the text, keeping the largest labels on the photo. */}
          <LinearGradient
            pointerEvents="none"
            colors={[palette.imageOverlayGradientStart, palette.imageOverlayGradientEnd]}
            style={{ height: spacing[8] }}
          />
          <View
            pointerEvents="none"
            style={{
              paddingHorizontal: spacing[4],
              backgroundColor: palette.imageOverlayGradientEnd,
              paddingBottom: spacing[3],
              gap: spacing[0.5],
            }}
          >
            <AppText
              variant="micro"
              style={{ color: palette.textOnDark, fontWeight: "800", textTransform: "uppercase" }}
            >
              {item.kickerLabel}
            </AppText>
            <AppText variant="h1" style={{ color: palette.textOnDark }}>
              {heroName}
            </AppText>
            {heroPrice ? (
              <AppText
                variant="bodySmallBold"
                style={[HOME_PRICE_STYLE, { color: palette.textOnDark }]}
              >
                {heroPrice}
              </AppText>
            ) : null}
          </View>
        </PressableScale>

        <View style={{ paddingVertical: spacing[3] }}>
          <RailScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            nestedScrollEnabled
            directionalLockEnabled
            {...railSnapProps(tileWidth, tileGap)}
            testID={`stall-spotlight-dishes-scroll-${item.id}`}
            contentContainerStyle={{
              paddingHorizontal: spacing[3],
              gap: tileGap,
            }}
          >
            {item.stripDishes.map((dish) => {
              const photoUrl = getVerifiedDishPhotoUrl(dish);
              const priceLabel = formatDishPrice(dish);
              return (
                <PressableScale
                  key={dish.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${dish.name}${priceLabel === "Price not listed" ? "" : `, ${priceLabel}`}`}
                  testID={`stall-spotlight-dish-${dish.id}`}
                  onPress={() => onOpenDish(dish, item.venue)}
                  style={{ width: tileWidth, gap: spacing[1] }}
                >
                  <View
                    style={{
                      width: tileWidth,
                      height: tileWidth,
                      borderRadius: radii.md,
                      overflow: "hidden",
                      backgroundColor: palette.surfaceRaised,
                    }}
                  >
                    {photoUrl ? (
                      <AccessibleImage
                        key={photoUrl}
                        source={{ uri: photoUrl }}
                        onError={() => onPhotoError(photoUrl)}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={120}
                        decorative
                        style={{ width: "100%", height: "100%" }}
                      />
                    ) : null}
                  </View>
                  {priceLabel !== "Price not listed" ? (
                    <AppText
                      variant="bodySmallBold"
                      style={[HOME_PRICE_STYLE, { color: palette.text }]}
                    >
                      {priceLabel}
                    </AppText>
                  ) : null}
                  <AppText
                    variant="micro"
                    numberOfLines={fontScale > 1 ? undefined : 2}
                    style={{ color: palette.text }}
                  >
                    {dish.name}
                  </AppText>
                </PressableScale>
              );
            })}
          </RailScrollView>
        </View>
      </View>
    </View>
  );
}

// The selector has already removed duplicates and ineligible dishes. Only promote
// photos from that same vetted strip, never from the stall's unfiltered menu.
function remainingCard(
  item: StallSpotlightItem,
  failed: ReadonlySet<string>,
): StallSpotlightItem[] {
  const stripDishes = item.stripDishes.filter((dish) => {
    const url = getVerifiedDishPhotoUrl(dish);
    return url && !failed.has(url);
  });
  const promote = !item.heroImageUrl || failed.has(item.heroImageUrl);
  if (stripDishes.length < (promote ? 5 : 4)) return [];
  if (!promote)
    return [stripDishes.length === item.stripDishes.length ? item : { ...item, stripDishes }];
  const heroDish = stripDishes[0]!;
  return [
    {
      ...item,
      heroDish,
      heroImageUrl: getVerifiedDishPhotoUrl(heroDish),
      isVenueCover: false,
      kickerLabel:
        item.venue.cuisineTags?.[0]?.trim() || heroDish.foodTypeTag?.trim() || "Featured stall",
      stripDishes: stripDishes.slice(1),
    },
  ];
}

export function StallSpotlightSection({
  items,
  cardWidth,
  onOpenDish,
  onOpenVenue,
  onPrefetchVenue,
}: {
  items: readonly StallSpotlightItem[];
  cardWidth: number;
  onOpenDish: (dish: DishDetail, venue: VenueSummary) => void;
  onOpenVenue: (item: StallSpotlightItem) => void;
  onPrefetchVenue?: (item: StallSpotlightItem) => void;
}) {
  const { palette, spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const onPhotoError = (url: string) => {
    setFailed((current) => (current.has(url) ? current : new Set(current).add(url)));
  };
  // A fresh feed may reuse the same stall ID. Only retain failures for URLs
  // still in the source feed, even while the affected card is hidden.
  if (failed.size) {
    const active = new Set(
      items.flatMap((item) => [
        item.heroImageUrl,
        ...item.stripDishes.map(getVerifiedDishPhotoUrl),
      ]),
    );
    const retained = [...failed].filter((url) => active.has(url));
    if (retained.length !== failed.size) setFailed(new Set(retained));
  }
  const visible = useMemo(
    () => items.flatMap((item) => remainingCard(item, failed)),
    [items, failed],
  );
  if (!visible.length) return null;
  const widthWithinMargins = width > 0 ? Math.min(cardWidth, Math.round(width * 0.9)) : cardWidth;

  return (
    <View
      testID="stall-spotlight-section"
      style={{ gap: spacing[3], width: widthWithinMargins, alignSelf: "center" }}
    >
      <AppText variant="h2" accessibilityRole="header" style={{ color: palette.text }}>
        Featured stalls
      </AppText>
      <View style={{ gap: spacing[4] }}>
        {visible.map((item) => (
          <StallSpotlightCard
            key={item.id}
            item={item}
            onPhotoError={onPhotoError}
            cardWidth={widthWithinMargins}
            onOpenDish={onOpenDish}
            onOpenVenue={onOpenVenue}
            onPrefetchVenue={onPrefetchVenue}
          />
        ))}
      </View>
    </View>
  );
}
