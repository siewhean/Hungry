import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PriceBasisTag } from "@/components/dish/PriceLabels";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { ChevronRight } from "@/components/ui/appSymbolIcons";

import { PagedRailScrollView } from "@/components/discover/home/PagedRailScrollView";
import { RailRingDividerCard } from "@/components/discover/home/RailRingDividerCard";
import { AppSymbol, AppText, PressableScale, RailScrollView, Skeleton } from "@/components/ui";
import { RAIL_PAGE_SIZE } from "@/features/discover/railPaging";
import type { EndlessRailItem } from "@/features/discover/useEndlessDishRail";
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

const hasPhotoUrl = (bite: Bite) =>
  [bite.photoUrl, ...(bite.mediaUrls ?? [])].some((url) => url.trim().length > 0);

/** The photo is most of the card: height as a share of its width. */
const BITE_PHOTO_RATIO = 0.8;

/** Wide enough to see the food, narrow enough that the next card shows. */
export function biteCardWidth(screenWidth: number) {
  return Math.round(Math.min(screenWidth * 0.62, 260));
}

/** One dish card, shared by every rail. A rating shows only when reviews stand behind it. */
const DiscoverBiteCard = memo(function DiscoverBiteCard({
  bite,
  reason,
  buttonId,
  cardWidth,
  getCardLabel,
  imageHeight,
  measureCatalogPaint,
  onOpen,
  onOptions,
  onPrefetch,
  variant,
}: {
  bite: Bite;
  buttonId: string;
  cardWidth: number;
  getCardLabel: (bite: Bite) => string;
  /** 0 draws no picture at all: the text-first card of a rail where no dish has a photo. */
  imageHeight: number;
  measureCatalogPaint: boolean;
  onOpen: (bite: Bite, buttonId: string) => void;
  /** Long press (or the "More options" screen reader action) on the card. */
  onOptions?: (bite: Bite) => void;
  onPrefetch: (bite: Bite) => void;
  /** Why this dish suits the diner ("Spicy, the way you like it"); only palate-ordered rails pass it. */
  reason?: string;
  variant: DiscoverBiteCardVariant;
}) {
  const { palette, radii, spacing, typography } = useHungryTheme();
  const chrome = useDiscoverCardChrome();
  const paint = useCatalogHomeCardVisibility(measureCatalogPaint && bite.price > 0);
  const hasRating = bite.cravingCount > 0 && bite.rating > 0;
  const compact = imageHeight === 0;
  // Without a picture nothing else tells the load timing that this card has none to wait for.
  const reportImageSource = paint?.onImageSourceChange;
  useEffect(() => {
    if (compact) reportImageSource?.(undefined);
  }, [compact, reportImageSource]);
  const handlePressIn = useCallback(() => onPrefetch(bite), [bite, onPrefetch]);
  const handlePress = useCallback(() => onOpen(bite, buttonId), [bite, buttonId, onOpen]);
  const handleOptions = useCallback(() => onOptions?.(bite), [bite, onOptions]);
  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === BITE_OPTIONS_ACTION) onOptions?.(bite);
    },
    [bite, onOptions],
  );

  return (
    <View
      ref={paint?.ref}
      collapsable={!paint}
      onLayout={paint?.onLayout}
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
        {compact ? null : (
          <DiscoverBiteImage
            bite={bite}
            height={imageHeight}
            onDisplay={paint?.onImageDisplay}
            onSourceChange={paint?.onImageSourceChange}
          />
        )}
        {/* Rating badge overlay: the rail is rating-based, not curated */}
        {variant === "topRated" && hasRating && !compact ? (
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
          <AppText
            variant="bodyBold"
            numberOfLines={compact ? 2 : 1}
            ellipsizeMode="tail"
            style={{
              color: palette.text,
              // Fixed lines keep every card in the rail the exact same height.
              minHeight: typography.bodyBold.lineHeight * (compact ? 2 : 1),
              ...(compact && onOptions ? { paddingRight: spacing[8] } : {}),
            }}
          >
            {bite.dishName}
          </AppText>
          <AppText
            variant={compact ? "bodySmall" : "micro"}
            style={{
              color: palette.textSecondary,
              minHeight: compact ? typography.bodySmall.lineHeight : typography.micro.lineHeight,
            }}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {bite.venueName}
          </AppText>
          {reason ? (
            <AppText
              variant="micro"
              tone="accent"
              numberOfLines={2}
              // Room for both lines on every card, so the prices line up along the rail.
              style={{ minHeight: typography.micro.lineHeight * 2 }}
            >
              {reason}
            </AppText>
          ) : null}
          <View style={[chrome.biteCardPriceRow, { alignItems: "center", minHeight: 22 }]}>
            {bite.price > 0 ? (
              <>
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
              </>
            ) : null}
            {(variant !== "price" || compact) && hasRating ? (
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
            backgroundColor: compact ? "transparent" : palette.surface,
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
  dividersByKey,
  getCardLabel,
  hasMore = false,
  infiniteLoop = false,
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
  title,
  titleBadge,
  variant,
}: {
  buttonId: string;
  /** False when the full-list screen is not registered in this build (release-01 core only). */
  canSeeAll: boolean;
  /** Every card the row can hold; it opens on `initialCount` and shows more as it is scrolled. */
  cards: Bite[];
  /** Optional inline ring/continuation dividers keyed by the dish ID immediately after the divider. */
  dividersByKey?: ReadonlyMap<
    string,
    Pick<Extract<EndlessRailItem<Bite>, { kind: "divider" }>, "label" | "dividerKind">
  >;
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
  hasMore?: boolean;
  infiniteLoop?: boolean;
  onSeeAll: (collection: DiscoverCollection) => void;
  rail: DiscoverCollection;
  /** Reason line per dish id, for a palate-ordered rail. */
  reasons?: ReadonlyMap<string, string>;
  /** Changes only when the rail should reset back to card 0 (e.g. area, chips, session refresh). */
  resetKey?: string;
  seeAllLabel: string;
  title: string;
  titleBadge?: ReactNode;
  variant: DiscoverBiteCardVariant;
}) {
  const { palette, radii, semanticSpacing, spacing } = useHungryTheme();
  // Decided once per set of cards, from the first page: a photo further along must not make the
  // whole rail change shape under the diner's finger.
  const layoutKey = resetKey ?? rail;
  const [compactState, setCompactState] = useState<{ key: string; compact: boolean } | undefined>(
    undefined,
  );
  const nextCompact =
    !isLoading && cards.length > 0 && compactState?.key !== layoutKey
      ? !cards.slice(0, initialCount ?? RAIL_PAGE_SIZE).some(hasPhotoUrl)
      : undefined;
  if (nextCompact !== undefined) {
    setCompactState({ key: layoutKey, compact: nextCompact });
  }
  const compact = nextCompact ?? compactState?.compact ?? false;
  const cardWidth = biteCardWidth(layout.screenWidth);
  const imageHeight = compact ? 0 : Math.round(cardWidth * BITE_PHOTO_RATIO);
  const impressionSentRef = useRef(false);
  const cardsRef = useRef(cards);
  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);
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
      <AppText
        variant="h2"
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{ color: palette.text, flexShrink: 1 }}
      >
        {title}
      </AppText>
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
          contentContainerStyle={{ gap: spacing[3], paddingHorizontal: semanticSpacing.screenEdge }}
        >
          <DiscoverFoodRailLoadingSkeleton
            cardWidth={cardWidth}
            imageHeight={imageHeight}
            withReason={reasons !== undefined}
          />
        </RailScrollView>
      ) : cards.length ? (
        <PagedRailScrollView
          items={cards}
          initialCount={initialCount ?? RAIL_PAGE_SIZE}
          resetKey={resetKey ?? rail}
          onReachEnd={onReachEnd}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          infiniteLoop={infiniteLoop}
          getItemKey={(bite) => bite.dishId ?? bite.id}
          style={scrollStyle}
          contentContainerStyle={{ gap: spacing[3], paddingHorizontal: semanticSpacing.screenEdge }}
          {...railSnapProps(cardWidth, spacing[3])}
          renderFooter={
            isLoadingMore
              ? () => (
                  <Skeleton
                    width={cardWidth}
                    height={imageHeight + (compact ? 128 : 76)}
                    borderRadius={radii.xl}
                  />
                )
              : undefined
          }
          renderItem={(bite, index) => {
            const divider = dividersByKey?.get(bite.dishId ?? bite.id);
            const card = (
              <DiscoverBiteCard
                key={`${rail}-${bite.id}`}
                bite={bite}
                buttonId={buttonId}
                cardWidth={cardWidth}
                getCardLabel={getCardLabel}
                imageHeight={imageHeight}
                measureCatalogPaint={index < 3}
                onOpen={handleOpenBite}
                onOptions={onBiteOptions}
                onPrefetch={onPrefetchBite}
                reason={reasons?.get(bite.dishId)}
                variant={variant}
              />
            );
            if (!divider) return card;
            return (
              <View
                key={`${rail}-wrap-${bite.id}`}
                style={{ flexDirection: "row", alignItems: "center", gap: spacing[3] }}
              >
                <RailRingDividerCard
                  label={divider.label}
                  kind={divider.dividerKind}
                  height={imageHeight + (compact ? 96 : 64)}
                />
                {card}
              </View>
            );
          }}
        />
      ) : null}
    </View>
  );
});
