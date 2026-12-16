import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PriceBasisTag } from "@/components/dish/PriceLabels";
import type { ReactNode } from "react";
import { Pressable, View, type LayoutChangeEvent } from "react-native";
import { ChevronRight } from "@/components/ui/appSymbolIcons";

import { PagedRailScrollView } from "@/components/discover/home/PagedRailScrollView";
import { AppSymbol, AppText, PressableScale, RailScrollView, Skeleton } from "@/components/ui";
import { RAIL_PAGE_SIZE } from "@/features/discover/railPaging";
import { DiscoverFoodRailLoadingSkeleton } from "@/components/discover/home/DiscoverLoadingSkeletons";
import { DiscoverBiteImage } from "@/components/discover/home/DiscoverImages";
import { useDiscoverCardChrome } from "@/components/discover/home/homeCardChrome";
import {
  DISCOVER_TEXT_LINK_HIT_SLOP,
  HOME_PRICE_STYLE,
  railSnapProps,
  type DiscoverBiteCardVariant,
  type DiscoverRailLayout,
} from "@/components/discover/home/homeLayout";
import type { DiscoverCollection } from "@/features/discover/bites";
import { useCatalogHomeCardVisibility } from "@/features/discover/catalogHomeVisibility";
import { trackAnalyticsEvent } from "@/lib/analytics";
import type { Bite } from "@/lib/services/types";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { useHungryTheme } from "@/theme";

export function DiscoverRailBadge({
  label,
  showStar = false,
  tone,
}: {
  label: string;
  /** Draws a filled star before the label, in the label's colour. */
  showStar?: boolean;
  tone: "accent" | "success";
}) {
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const isAccent = tone === "accent";
  const labelColor = isAccent
    ? palette.textOnOrange
    : colorScheme === "dark"
      ? palette.textOnOrange
      : palette.white;
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: isAccent ? palette.orangeControl : palette.statusFast,
        borderRadius: radii.sm,
        flexDirection: "row",
        gap: spacing[0.5],
        paddingHorizontal: spacing[2],
        paddingVertical: spacing[0.5],
      }}
    >
      {showStar ? <AppSymbol name="rating" size={11} color={labelColor} /> : null}
      <AppText variant="micro" style={{ color: labelColor, fontWeight: "800" }}>
        {label}
      </AppText>
    </View>
  );
}

const BITE_OPTIONS_ACTION = "moreOptions";

/** One dish card, shared by every rail. A rating shows only when reviews stand behind it. */
const DiscoverBiteCard = memo(function DiscoverBiteCard({
  bite,
  reason,
  buttonId,
  cardWidth,
  getCardLabel,
  imageHeight,
  measureCatalogPaint,
  onMeasure,
  onOpen,
  onOptions,
  onPrefetch,
  variant,
}: {
  bite: Bite;
  buttonId: string;
  cardWidth: number;
  getCardLabel: (bite: Bite) => string;
  imageHeight: number;
  measureCatalogPaint: boolean;
  /** The card's drawn height, so the loading card at the row's end matches it. */
  onMeasure?: (height: number) => void;
  onOpen: (bite: Bite, buttonId: string) => void;
  /** Long press (or the "More options" screen reader action) on the card. */
  onOptions?: (bite: Bite) => void;
  onPrefetch: (bite: Bite) => void;
  /** Why this dish suits the diner ("Spicy, the way you like it"); only palate-ordered rails pass it. */
  reason?: string;
  variant: DiscoverBiteCardVariant;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const chrome = useDiscoverCardChrome();
  const paint = useCatalogHomeCardVisibility(measureCatalogPaint && bite.price > 0);
  const hasRating = bite.cravingCount > 0 && bite.rating > 0;
  const handlePressIn = useCallback(() => onPrefetch(bite), [bite, onPrefetch]);
  const handlePress = useCallback(() => onOpen(bite, buttonId), [bite, buttonId, onOpen]);
  const handleOptions = useCallback(() => onOptions?.(bite), [bite, onOptions]);
  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === BITE_OPTIONS_ACTION) onOptions?.(bite);
    },
    [bite, onOptions],
  );

  const paintLayout = paint?.onLayout;
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      paintLayout?.();
      onMeasure?.(event.nativeEvent.layout.height);
    },
    [onMeasure, paintLayout],
  );

  return (
    <View
      ref={paint?.ref}
      collapsable={!paint && !onMeasure}
      onLayout={paint || onMeasure ? handleLayout : undefined}
      style={{ width: cardWidth }}
    >
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={getCardLabel(bite)}
        accessibilityActions={
          onOptions
            ? [{ name: BITE_OPTIONS_ACTION, label: "Not for me, or show less of this food" }]
            : undefined
        }
        onAccessibilityAction={onOptions ? handleAccessibilityAction : undefined}
        onPressIn={handlePressIn}
        onPress={handlePress}
        onLongPress={onOptions ? handleOptions : undefined}
        style={chrome.biteCardShell(cardWidth)}
      >
        <DiscoverBiteImage
          bite={bite}
          height={imageHeight}
          onDisplay={paint?.onImageDisplay}
          onSourceChange={paint?.onImageSourceChange}
        />
        {/* Rating badge overlay: the rail is rating-based, not curated */}
        {variant === "topRated" && hasRating ? (
          <View
            style={{
              alignItems: "center",
              backgroundColor: palette.orangeControl,
              borderRadius: radii.sm,
              flexDirection: "row",
              gap: spacing[0.5],
              left: spacing[2],
              paddingHorizontal: spacing[2],
              paddingVertical: spacing[0.5],
              position: "absolute",
              top: spacing[2],
            }}
          >
            <AppSymbol name="rating" size={11} color={palette.textOnPrimary} />
            <AppText variant="micro" style={{ color: palette.textOnPrimary, fontWeight: "800" }}>
              {bite.rating.toFixed(1)}
            </AppText>
          </View>
        ) : null}
        <View style={chrome.biteCardBody}>
          <AppText variant="bodySmallBold" numberOfLines={1} style={{ color: palette.text }}>
            {bite.dishName}
          </AppText>
          <AppText variant="micro" style={{ color: palette.textSecondary }} numberOfLines={1}>
            {bite.venueName}
          </AppText>
          {reason ? (
            <AppText variant="micro" tone="accent" numberOfLines={1}>
              {reason}
            </AppText>
          ) : null}
          <View style={chrome.biteCardPriceRow}>
            <AppText
              variant="bodySmallBold"
              style={{
                color: bite.priceBasis === "delivery" ? palette.warningText : palette.text,
                ...HOME_PRICE_STYLE,
              }}
            >
              {bite.priceBasis === "delivery" ? "~" : ""}S${bite.price.toFixed(2)}
            </AppText>
            <PriceBasisTag basis={bite.priceBasis} />
            {variant !== "price" && hasRating ? (
              <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
                <AppSymbol name="rating" size={12} color={palette.ratingStar} />
                <AppText variant="micro" style={{ color: palette.text, fontWeight: "700" }}>
                  {bite.rating.toFixed(1)}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>
      </PressableScale>
      {onOptions ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`More options for ${bite.dishName}`}
          hitSlop={8}
          onPress={handleOptions}
          style={{
            alignItems: "center",
            backgroundColor: palette.surface,
            borderRadius: radii.pill,
            height: 28,
            justifyContent: "center",
            position: "absolute",
            right: spacing[2],
            top: spacing[2],
            width: 28,
          }}
        >
          <AppSymbol name="rowActions" size={16} color={palette.text} />
        </PressableScale>
      ) : null}
    </View>
  );
});

/** A titled horizontal rail of dish cards whose title opens the full list, with a loading state and a filter-empty state. */
export const DiscoverBiteRail = memo(function DiscoverBiteRail({
  buttonId,
  canSeeAll,
  cards,
  getCardLabel,
  initialCount,
  isLoading,
  isLoadingMore = false,
  isVisible,
  layout,
  onBiteOptions,
  onOpenBite,
  onPrefetchBite,
  onPrefetchCollection,
  onReachEnd,
  onSeeAll,
  rail,
  reasons,
  resetKey,
  seeAllLabel,
  subtitle,
  title,
  titleBadge,
  variant,
}: {
  buttonId: string;
  /** False when the full-list screen is not registered in this build (release-01 core only). */
  canSeeAll: boolean;
  /** Every card the row can hold; it opens on `initialCount` and shows more as it is scrolled. */
  cards: Bite[];
  getCardLabel: (bite: Bite) => string;
  /** Cards shown before any scrolling (the row's first page). */
  initialCount?: number;
  isLoading: boolean;
  /** True while an async endless-rail page is loading at the right edge. */
  isLoadingMore?: boolean;
  /** Home is on screen (not a tab warm-up), so an impression is real. */
  isVisible: boolean;
  layout: DiscoverRailLayout;
  /** Long press on a card: "Not for me" and "Show less of this food". */
  onBiteOptions?: (bite: Bite) => void;
  onOpenBite: (bite: Bite, buttonId: string) => void;
  onPrefetchBite: (bite: Bite) => void;
  onPrefetchCollection: (collection: DiscoverCollection) => void;
  /** Every card is on show and the diner nears the end: fetch more for the row. */
  onReachEnd?: () => void;
  onSeeAll: (collection: DiscoverCollection) => void;
  rail: DiscoverCollection;
  /** Reason line per dish id, for a palate-ordered rail. */
  reasons?: ReadonlyMap<string, string>;
  /** Changes only when the rail should reset back to card 0 (e.g. area, chips, session refresh). */
  resetKey?: string;
  seeAllLabel: string;
  /** A short line under the title (the needs a dietary row applies). */
  subtitle?: string;
  title: string;
  titleBadge?: ReactNode;
  variant: DiscoverBiteCardVariant;
}) {
  const { palette, radii, semanticSpacing, spacing } = useHungryTheme();
  // The first card's drawn height, for the loading card at the row's end. Until a card has been
  // drawn the loading card is the photo's height.
  const [cardHeight, setCardHeight] = useState<number>();
  const handleMeasureCard = useCallback((height: number) => {
    setCardHeight((current) =>
      current !== undefined && Math.abs(current - height) < 1 ? current : height,
    );
  }, []);
  const impressionSentRef = useRef(false);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const scrollStyle = useMemo(
    () => ({ marginLeft: -semanticSpacing.screenEdge, width: layout.screenWidth }),
    [layout.screenWidth, semanticSpacing.screenEdge],
  );

  // Once per visit, when the rail first shows dishes on screen (not on every filter change).
  // Leaving Home ends the visit, so coming back counts again.
  useEffect(() => {
    if (!isVisible) {
      impressionSentRef.current = false;
      return;
    }
    if (isLoading || cards.length === 0 || impressionSentRef.current) return;
    const firstPage = cards.slice(0, initialCount ?? cards.length);
    impressionSentRef.current = true;
    useFeedFeedbackStore.getState().recordRailImpressions(firstPage.map((card) => card.dishId));
    trackAnalyticsEvent("discover_rail_impression", {
      surface: "home",
      rail,
      count: firstPage.length,
      // In on-screen order, so a card's position and what it was shown beside can be read later.
      dish_ids: firstPage.map((card) => card.dishId),
    });
  }, [cards.length, initialCount, isLoading, isVisible, rail]);
  const handleOpenBite = useCallback(
    (bite: Bite, cardButtonId: string) => {
      trackAnalyticsEvent("discover_card_opened", {
        surface: "home",
        rail,
        rail_id: rail,
        kind: "dish",
        dish_id: bite.dishId,
        venue_id: bite.venueId,
        recommendation_id: bite.dishId,
        position: Math.max(
          0,
          cardsRef.current.findIndex((card) => card.id === bite.id),
        ),
      });
      onOpenBite(bite, cardButtonId);
    },
    [onOpenBite, rail],
  );
  const titleRow = (
    <>
      <View style={{ flexShrink: 1 }}>
        <AppText variant="h2" numberOfLines={2} style={{ color: palette.text }}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {titleBadge}
    </>
  );

  return (
    <View style={{ gap: layout.contentGap }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          justifyContent: "space-between",
        }}
      >
        {canSeeAll ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={seeAllLabel}
            hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
            onPressIn={() => onPrefetchCollection(rail)}
            onPress={() => onSeeAll(rail)}
            style={{
              alignItems: "center",
              flex: 1,
              flexDirection: "row",
              justifyContent: "space-between",
              gap: spacing[2],
              minHeight: 44,
            }}
          >
            {titleRow}
            <AppSymbol
              name="chevron.right"
              fallback={ChevronRight}
              size={20}
              color={palette.textMuted}
            />
          </Pressable>
        ) : (
          <View
            style={{
              alignItems: "center",
              flex: 1,
              flexDirection: "row",
              gap: spacing[2],
              minHeight: 44,
            }}
          >
            {titleRow}
          </View>
        )}
      </View>
      {isLoading ? (
        <RailScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={scrollStyle}
          contentContainerStyle={{ gap: spacing[4], paddingHorizontal: semanticSpacing.screenEdge }}
        >
          <DiscoverFoodRailLoadingSkeleton
            cardWidth={layout.cardWidth}
            imageHeight={layout.imageHeight}
            withReason={reasons !== undefined}
          />
        </RailScrollView>
      ) : cards.length ? (
        <PagedRailScrollView
          items={cards}
          initialCount={initialCount ?? RAIL_PAGE_SIZE}
          resetKey={resetKey ?? rail}
          onReachEnd={onReachEnd}
          style={scrollStyle}
          contentContainerStyle={{ gap: spacing[4], paddingHorizontal: semanticSpacing.screenEdge }}
          {...railSnapProps(layout.cardWidth, spacing[4])}
          renderFooter={
            isLoadingMore
              ? () => (
                  <Skeleton
                    width={layout.cardWidth}
                    height={cardHeight ?? layout.imageHeight}
                    borderRadius={radii.xl}
                  />
                )
              : undefined
          }
          renderItem={(bite, index) => (
            <DiscoverBiteCard
              key={`${rail}-${bite.id}`}
              bite={bite}
              buttonId={buttonId}
              cardWidth={layout.cardWidth}
              getCardLabel={getCardLabel}
              imageHeight={layout.imageHeight}
              measureCatalogPaint={index < 3}
              onMeasure={index === 0 ? handleMeasureCard : undefined}
              onOpen={handleOpenBite}
              onOptions={onBiteOptions}
              onPrefetch={onPrefetchBite}
              reason={reasons?.get(bite.dishId)}
              variant={variant}
            />
          )}
        />
      ) : null}
    </View>
  );
});
