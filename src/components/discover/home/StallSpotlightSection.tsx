import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { RatingStar } from "@/components/ui/RatingStar";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { displayDishName } from "@/features/discover/displayDishName";
import {
  getFeaturedHeroUrl,
  getVerifiedDishPhotoUrl,
  remainingFeaturedPhotos,
  type StallSpotlightItem,
} from "@/features/discover/stallSpotlight";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import type { HomePickTiming } from "@/lib/monitoring/homePickTiming";
import { useHungryTheme } from "@/theme";
import type { DishDetail, VenueSummary } from "@/types/domain";

const CARD_HEIGHT_RATIO = 1.23;
const CARD_BORDER = 1;

const stripScrollOffsets = new Map<string, number>();
const prefetchedSpotlightUrls = new Set<string>();

export function clearSpotlightScrollOffsets(): void {
  stripScrollOffsets.clear();
}

export function getSpotlightScrollOffset(venueId: string): number {
  return stripScrollOffsets.get(venueId) ?? 0;
}

export function StallSpotlightSkeleton({ cardWidth }: { cardWidth: number }) {
  const { palette, radii, shadows, spacing } = useHungryTheme();
  const { width, fontScale } = useWindowDimensions();
  const resolvedWidth = width > 0 ? Math.min(cardWidth, Math.round(width * 0.9)) : cardWidth;
  const contentWidth = resolvedWidth - CARD_BORDER * 2;
  const visibleDishes = fontScale >= 1.7 ? 1 : fontScale >= 1.2 ? 2 : 3;
  const tileGap = spacing[2];
  const tileWidth = Math.floor((contentWidth - spacing[3] - spacing[4]) / visibleDishes - tileGap);
  const heroHeight = Math.round(resolvedWidth * 0.55);

  return (
    <View
      testID="stall-spotlight-skeleton"
      accessibilityLabel="Loading featured stalls"
      style={[
        shadows.card,
        {
          backgroundColor: palette.surface,
          borderRadius: radii.xl,
          width: resolvedWidth,
          minHeight: Math.round(resolvedWidth * CARD_HEIGHT_RATIO),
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
        <View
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
          <View
            style={{
              width: 46,
              height: 46,
              borderRadius: radii.md,
              backgroundColor: palette.surfaceRaised,
            }}
          />
          <View style={{ flex: 1, gap: spacing[1.5] }}>
            <View
              style={{
                width: "55%",
                height: spacing[4],
                borderRadius: radii.sm,
                backgroundColor: palette.surfaceRaised,
              }}
            />
            <View
              style={{
                width: "75%",
                height: spacing[3],
                borderRadius: radii.sm,
                backgroundColor: palette.surfaceRaised,
              }}
            />
          </View>
        </View>
        <View
          style={{
            height: heroHeight,
            backgroundColor: palette.surfaceRaised,
            justifyContent: "flex-end",
            padding: spacing[4],
            gap: spacing[2],
          }}
        >
          <View
            style={{
              width: Math.round(resolvedWidth * 0.28),
              height: spacing[3],
              borderRadius: radii.sm,
              backgroundColor: palette.bgMuted,
            }}
          />
          <View
            style={{
              width: Math.round(resolvedWidth * 0.62),
              height: spacing[6],
              borderRadius: radii.sm,
              backgroundColor: palette.bgMuted,
            }}
          />
        </View>
        <View
          style={{
            flexDirection: "row",
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[3],
            gap: tileGap,
          }}
        >
          {Array.from({ length: visibleDishes }).map((_, idx) => (
            <View key={idx} style={{ width: tileWidth, gap: spacing[1.5] }}>
              <View
                style={{
                  width: tileWidth,
                  height: tileWidth,
                  borderRadius: radii.md,
                  backgroundColor: palette.surfaceRaised,
                }}
              />
              <View
                style={{
                  width: Math.round(tileWidth * 0.5),
                  height: spacing[3],
                  borderRadius: radii.sm,
                  backgroundColor: palette.surfaceRaised,
                }}
              />
              <View
                style={{
                  width: Math.round(tileWidth * 0.85),
                  height: spacing[3],
                  borderRadius: radii.sm,
                  backgroundColor: palette.surfaceRaised,
                }}
              />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

interface StallSpotlightCardProps {
  timing?: HomePickTiming;
  item: StallSpotlightItem;
  onPhotoError: (url: string) => void;
  retryCountsByUrl?: Readonly<Record<string, number>>;
  cardWidth: number;
  onOpenDish: (dish: DishDetail, venue: VenueSummary) => void;
  onOpenVenue: (item: StallSpotlightItem) => void;
  onPrefetchVenue?: (item: StallSpotlightItem) => void;
}

export function StallSpotlightCard({
  timing,
  item,
  onPhotoError,
  retryCountsByUrl,
  cardWidth,
  onOpenDish,
  onOpenVenue,
  onPrefetchVenue,
}: StallSpotlightCardProps) {
  const { palette, radii, shadows, spacing, typography } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const contentWidth = cardWidth - CARD_BORDER * 2;
  const heroMinHeight =
    fontScale >= 1.35 ? Math.round(cardWidth * 0.4) : Math.round(cardWidth * 0.55);
  // Three photos plus a glimpse of the next. At larger text sizes give
  // each label more room rather than shrinking or clipping the variant.
  const visibleDishes = fontScale >= 1.7 ? 1 : fontScale >= 1.2 ? 2 : 3;
  const tileGap = spacing[2];
  const tileWidth = Math.floor((contentWidth - spacing[3] - spacing[4]) / visibleDishes - tileGap);
  const heroUrl = item.heroImageUrl;
  const imageKey = heroUrl
    ? JSON.stringify([heroUrl, retryCountsByUrl?.[heroUrl] ?? 0])
    : undefined;
  const imageFrame = useRef<View>(null);
  const [displayed, setDisplayed] = useState<string>();
  useLayoutEffect(() => {
    if (timing && imageKey && imageKey === displayed && imageFrame.current)
      return timing.displayed(imageFrame.current);
  }, [timing, imageKey, displayed]);
  const heroName = item.isVenueCover ? item.venue.name : displayDishName(item.heroDish.name);
  const price = item.isVenueCover ? undefined : formatDishPrice(item.heroDish);
  const heroPrice = price === "Price not listed" ? undefined : price;
  const rating = item.rating && item.reviewCount > 0 ? item.rating.toFixed(1) : undefined;
  const venueLabel = [
    `View ${item.venue.name}`,
    item.isVerifiedClosed ? "Closed now" : item.isVerifiedOpen ? "Open now" : null,
    item.locationLabel,
    rating && `${rating} out of 5, ${item.reviewCount} reviews`,
  ]
    .filter(Boolean)
    .join(", ");
  const savedOffset = stripScrollOffsets.get(item.id) ?? 0;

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
              {item.isVerifiedClosed ? (
                <View
                  testID={`stall-spotlight-closed-${item.id}`}
                  style={{
                    backgroundColor: palette.bgMuted,
                    borderRadius: radii.sm,
                    paddingHorizontal: spacing[1.5],
                    paddingVertical: spacing[0.5],
                  }}
                >
                  <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                    Closed now
                  </AppText>
                </View>
              ) : item.isVerifiedOpen ? (
                <View
                  testID={`stall-spotlight-open-${item.id}`}
                  style={{
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderRadius: radii.sm,
                    paddingHorizontal: spacing[1.5],
                    paddingVertical: spacing[0.5],
                  }}
                >
                  <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
                    Open now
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
          accessibilityHint="Opens stall details"
          onPressIn={() => onPrefetchVenue?.(item)}
          onPress={() => onOpenVenue(item)}
          style={{
            minHeight: heroMinHeight,
            // Keep food visible above the scrim even when a scaled title wraps.
            paddingTop: Math.round(cardWidth * 0.2),
            flexGrow: 1,
            justifyContent: "flex-end",
            backgroundColor: palette.surfaceRaised,
          }}
        >
          {heroUrl ? (
            <View
              ref={imageFrame}
              collapsable={false}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            >
              <AccessibleImage
                key={imageKey}
                onDisplay={() => setDisplayed(imageKey)}
                source={{ uri: heroUrl }}
                onError={() => onPhotoError(heroUrl)}
                contentFit="cover"
                cachePolicy="memory-disk"
                priority="high"
                transition={reduceMotion ? 0 : 150}
                decorative
                style={StyleSheet.absoluteFill}
              />
            </View>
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
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                columnGap: spacing[2],
              }}
            >
              <AppText
                variant="micro"
                style={{ color: palette.textOnDark, fontWeight: "800", textTransform: "uppercase" }}
              >
                {item.kickerLabel}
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
            <AppText variant="h1" style={{ color: palette.textOnDark }}>
              {heroName}
            </AppText>
          </View>
        </PressableScale>

        <View style={{ paddingVertical: spacing[3], position: "relative" }}>
          <RailScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            nestedScrollEnabled
            directionalLockEnabled
            scrollEventThrottle={16}
            {...railSnapProps(tileWidth, tileGap)}
            contentOffset={savedOffset > 0 ? { x: savedOffset, y: 0 } : undefined}
            onScroll={(event) => {
              stripScrollOffsets.set(item.id, Math.max(0, event.nativeEvent.contentOffset.x));
            }}
            onMomentumScrollEnd={(event) => {
              stripScrollOffsets.set(item.id, Math.max(0, event.nativeEvent.contentOffset.x));
            }}
            onScrollEndDrag={(event) => {
              stripScrollOffsets.set(item.id, Math.max(0, event.nativeEvent.contentOffset.x));
            }}
            testID={`stall-spotlight-dishes-scroll-${item.id}`}
            contentContainerStyle={{
              paddingHorizontal: spacing[3],
              gap: tileGap,
            }}
          >
            {item.stripDishes.map((dish) => {
              const photoUrl = getVerifiedDishPhotoUrl(dish);
              const dishName = displayDishName(dish.name);
              const priceLabel = formatDishPrice(dish);
              return (
                <PressableScale
                  key={dish.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${dishName}${priceLabel === "Price not listed" ? "" : `, ${priceLabel}`}`}
                  accessibilityHint="Opens dish details"
                  testID={`stall-spotlight-dish-${dish.id}`}
                  onPress={() => onOpenDish(dish, item.venue)}
                  style={{ width: tileWidth, gap: spacing[1] }}
                >
                  <View
                    style={{
                      width: tileWidth,
                      height: tileWidth,
                      borderRadius: radii.md,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: palette.border,
                      overflow: "hidden",
                      backgroundColor: palette.surfaceRaised,
                    }}
                  >
                    {photoUrl ? (
                      <AccessibleImage
                        key={`${photoUrl}:${retryCountsByUrl?.[photoUrl] ?? 0}`}
                        source={{ uri: photoUrl }}
                        onError={() => onPhotoError(photoUrl)}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={reduceMotion ? 0 : 120}
                        decorative
                        style={{ width: "100%", height: "100%" }}
                      />
                    ) : null}
                  </View>
                  <View style={{ minHeight: typography.bodySmallBold.lineHeight }}>
                    {priceLabel !== "Price not listed" ? (
                      <AppText
                        variant="bodySmallBold"
                        numberOfLines={1}
                        style={[HOME_PRICE_STYLE, { color: palette.text }]}
                      >
                        {priceLabel}
                      </AppText>
                    ) : (
                      <AppText
                        variant="bodySmallBold"
                        numberOfLines={1}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                        style={[HOME_PRICE_STYLE, { color: "transparent" }]}
                      >
                        {" "}
                      </AppText>
                    )}
                  </View>
                  <AppText
                    variant="bodySmall"
                    numberOfLines={2}
                    ellipsizeMode="tail"
                    style={{
                      color: palette.text,
                      lineHeight: typography.bodySmall.fontSize + spacing[1],
                      minHeight: (typography.bodySmall.fontSize + spacing[1]) * 2,
                    }}
                  >
                    {dishName}
                  </AppText>
                </PressableScale>
              );
            })}
          </RailScrollView>
          {item.stripDishes.length > visibleDishes ? (
            <LinearGradient
              pointerEvents="none"
              testID={`stall-spotlight-peek-fade-${item.id}`}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              colors={["rgba(0,0,0,0)", palette.surface]}
              style={{
                position: "absolute",
                top: spacing[3],
                bottom: spacing[3],
                right: 0,
                width: spacing[6],
              }}
            />
          ) : null}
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
  const photos = remainingFeaturedPhotos(item, failed);
  if (photos.length < 5) return [];
  const heroDish = photos.find((dish) => getFeaturedHeroUrl(dish) !== null);
  if (!heroDish) return [];
  const stripDishes = photos.filter((dish) => dish !== heroDish);
  if (
    !item.isVenueCover &&
    heroDish === item.heroDish &&
    item.heroImageUrl === getFeaturedHeroUrl(heroDish)
  ) {
    return [stripDishes.length === item.stripDishes.length ? item : { ...item, stripDishes }];
  }
  return [
    {
      ...item,
      heroDish,
      heroImageUrl: getFeaturedHeroUrl(heroDish),
      isVenueCover: false,
      kickerLabel:
        item.venue.cuisineTags?.[0]?.trim() || heroDish.foodTypeTag?.trim() || "Featured stall",
      stripDishes,
    },
  ];
}

export function StallSpotlightSection({
  items,
  loading = false,
  cardWidth,
  onOpenDish,
  onOpenVenue,
  onPrefetchVenue,
}: {
  items: readonly StallSpotlightItem[];
  loading?: boolean;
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
  useEffect(() => {
    if (visible.length === 0) return;
    const toPrefetch: string[] = [];
    for (const item of visible) {
      const candidates = [
        item.heroImageUrl,
        ...item.stripDishes.slice(0, 3).map(getVerifiedDishPhotoUrl),
      ];
      for (const url of candidates) {
        if (!url || prefetchedSpotlightUrls.has(url)) continue;
        prefetchedSpotlightUrls.add(url);
        toPrefetch.push(url);
        if (toPrefetch.length >= 12) break;
      }
      if (toPrefetch.length >= 12) break;
    }
    if (toPrefetch.length === 0) return;
    void import("expo-image")
      .then(({ Image }) => Image?.prefetch?.(toPrefetch, { cachePolicy: "memory-disk" }))
      .catch(() => undefined);
  }, [visible]);

  const widthWithinMargins = width > 0 ? Math.min(cardWidth, Math.round(width * 0.9)) : cardWidth;

  if (!visible.length && !loading) return null;

  return (
    <View
      testID="stall-spotlight-section"
      style={{ gap: spacing[3], width: widthWithinMargins, alignSelf: "center" }}
    >
      <AppText
        variant="h2"
        accessibilityRole="header"
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{ color: palette.text }}
      >
        Featured stalls
      </AppText>
      {visible.length > 0 ? (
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
      ) : (
        <StallSpotlightSkeleton cardWidth={widthWithinMargins} />
      )}
    </View>
  );
}

/**
 * Standalone, memoized Featured Stall item for virtualized vertical interleaving in
 * `DiscoverHomeScreen`. Manages its own failed-photo promotion and viewport image
 * prefetching so sibling cards never re-render when another card loads or errors.
 */
export function FeaturedStallFeedItem({
  timing,
  item,
  cardWidth,
  showSectionHeader = false,
  distanceBanner,
  isOffline = false,
  onStallUnusable,
  onOpenDish,
  onOpenVenue,
  onPrefetchVenue,
}: {
  item: StallSpotlightItem;
  cardWidth: number;
  timing?: HomePickTiming;
  showSectionHeader?: boolean;
  distanceBanner?: string;
  isOffline?: boolean;
  onStallUnusable?: (venueId: string) => void;
  onOpenDish: (dish: DishDetail, venue: VenueSummary) => void;
  onOpenVenue: (item: StallSpotlightItem) => void;
  onPrefetchVenue?: (item: StallSpotlightItem) => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [retryCountsByUrl, setRetryCountsByUrl] = useState<Record<string, number>>({});
  const retriedOnline = useRef(new Set<string>());
  const interrupted = useRef(new Set<string>());
  // Restart interrupted requests on reconnect, without remounting successful images
  // or spending the one online retry on an offline failure.
  useEffect(() => {
    if (isOffline || !interrupted.current.size) return;
    const urls = [...interrupted.current];
    interrupted.current.clear();
    setRetryCountsByUrl((current) => {
      const next = { ...current };
      for (const url of urls) next[url] = (next[url] ?? 0) + 1;
      return next;
    });
  }, [isOffline]);
  const reportedUnusableRef = useRef<Set<string>>(new Set());

  const onPhotoError = (url: string) => {
    if (isOffline) {
      interrupted.current.add(url);
      return;
    }
    if (!retriedOnline.current.has(url)) {
      retriedOnline.current.add(url);
      setRetryCountsByUrl((current) => ({ ...current, [url]: (current[url] ?? 0) + 1 }));
      return;
    }
    setFailed((current) => (current.has(url) ? current : new Set(current).add(url)));
  };

  const resolved = useMemo(() => remainingCard(item, failed)[0] ?? null, [item, failed]);

  useEffect(() => {
    if (resolved || isOffline || !onStallUnusable) return;
    if (reportedUnusableRef.current.has(item.id)) return;
    reportedUnusableRef.current.add(item.id);
    onStallUnusable(item.id);
  }, [isOffline, item.id, onStallUnusable, resolved]);

  useEffect(() => {
    if (!resolved) return;
    const candidates = [
      resolved.heroImageUrl,
      ...resolved.stripDishes.slice(0, 3).map(getVerifiedDishPhotoUrl),
    ].filter(
      (url): url is string =>
        typeof url === "string" && url.length > 0 && !prefetchedSpotlightUrls.has(url),
    );
    if (candidates.length === 0) return;
    for (const url of candidates) prefetchedSpotlightUrls.add(url);
    void import("expo-image")
      .then(({ Image }) => Image?.prefetch?.(candidates, { cachePolicy: "memory-disk" }))
      .catch(() => undefined);
  }, [resolved]);

  const widthWithinMargins = width > 0 ? Math.min(cardWidth, Math.round(width * 0.9)) : cardWidth;

  if (!resolved) return null;

  return (
    <View style={{ gap: spacing[3], width: widthWithinMargins, alignSelf: "center" }}>
      {showSectionHeader ? (
        <AppText
          variant="h2"
          accessibilityRole="header"
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{ color: palette.text }}
        >
          Featured stalls
        </AppText>
      ) : null}
      {distanceBanner ? (
        <View
          testID={`featured-ring-banner-${item.id}`}
          style={{
            alignSelf: "flex-start",
            backgroundColor: palette.bgSoft,
            borderColor: palette.border,
            borderRadius: radii.pill,
            borderWidth: 1,
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[1],
          }}
        >
          <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
            {distanceBanner}
          </AppText>
        </View>
      ) : null}
      <StallSpotlightCard
        timing={timing}
        item={resolved}
        onPhotoError={onPhotoError}
        retryCountsByUrl={retryCountsByUrl}
        cardWidth={widthWithinMargins}
        onOpenDish={onOpenDish}
        onOpenVenue={onOpenVenue}
        onPrefetchVenue={onPrefetchVenue}
      />
    </View>
  );
}
