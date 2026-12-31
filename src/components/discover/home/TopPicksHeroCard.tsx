import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Animated, AppState, StyleSheet, useWindowDimensions, View } from "react-native";

import { HOME_PRICE_STYLE } from "@/components/discover/home/homeLayout";
import { AccessibleImage, AppSymbol, AppText, PressableScale } from "@/components/ui";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { displayDishName } from "@/features/discover/displayDishName";
import {
  createTopPickDwellTracker,
  type TopPickRowLayout,
} from "@/features/discover/topPicksFeedback";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { explainDishForPalate } from "@/lib/ai/tasteExplanation";
import { tasteTrust } from "@/lib/ai/tasteTrust";
import { isHungryAiDishAssetUrl, sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { Bite } from "@/lib/services/types";
import { halfVisible, type HomePickTiming, type PickRead } from "@/lib/monitoring/homePickTiming";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail, UserProfile } from "@/types/domain";

interface TopPicksHeroCardProps {
  mealLabel: string;
  bites: readonly Bite[];
  dishById: ReadonlyMap<string, DishDetail>;
  reasonByDishId?: ReadonlyMap<string, string>;
  /** Saved dish IDs for the Lead #1 heart toggle. */
  savedDishIds?: ReadonlySet<string>;
  onToggleSave?: (bite: Bite, dish?: DishDetail) => void;
  /** Verified venue open states; "Open" renders only when explicitly "open". */
  openStatusByVenueId?: ReadonlyMap<string, "open" | "unknown" | "closed">;
  /** Optional concise dietary filter context shown under "Within 1 km". */
  activeDietaryLabels?: readonly string[];
  /** Tracks per-dish visibility only while the host screen is focused. */
  isFocused?: boolean;
  /** The Home scroll view and the card are measured in the same native coordinate system. */
  measureViewport?: (receive: (top: number, bottom: number) => void) => void;
  inspectRef?: RefObject<(() => void) | null>;
  exposureScope?: string;
  timing?: HomePickTiming;
  read?: PickRead;
  /** Fired once per dish after it remains individually visible for TOP_PICK_DWELL_MS (2s). */
  onFirstVisible?: (at: number) => void;
  onDishImpression?: (bite: Bite, position: number) => void;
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

// Only use media belonging to the ranked dish. A gallery photo is preferable
// to an illustration even when the latter was returned as the primary asset.
function pickMedia(bite: Bite, dish?: DishDetail) {
  const primary =
    !bite.imageSourceType || ["dish", "dish_image"].includes(bite.imageSourceType)
      ? bite.photoUrl
      : undefined;
  const candidates = [primary, dish?.imageUrl, ...(dish?.gallery ?? [])]
    .map((url) => sanitizeCatalogImageUrl(url, { rightsStatus: dish?.mediaRightsStatus }))
    .filter((uri): uri is string => Boolean(uri && !/\(\d+$/.test(new URL(uri).pathname)));
  const media = [...new Set(candidates)].map((uri) => ({
    uri,
    illustration:
      isHungryAiDishAssetUrl(uri) ||
      (dish?.mediaRightsStatus === "ai_illustrative" &&
        uri === sanitizeCatalogImageUrl(dish.imageUrl || primary)),
  }));
  const real = media.filter((item) => !item.illustration);
  return (real.length ? real : media).slice(0, 3);
}

function PickPhoto({
  media,
  rank,
  transition,
  stacked,
  onExhausted,
  exhausted,
}: {
  exhausted: boolean;
  onExhausted: () => void;
  media: ReturnType<typeof pickMedia>;
  rank: number;
  transition: number;
  stacked: boolean;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const [index, setIndex] = useState(0);
  const photo = exhausted ? undefined : media[index];
  const lead = rank === 1;
  const size = lead ? spacing[24] + spacing[3] : spacing[16];
  return (
    <View
      testID={lead ? "top-picks-lead-photo" : "top-picks-photo-" + rank}
      style={{
        width: stacked ? "100%" : size,
        height: stacked ? spacing[24] + spacing[12] : size,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderRadius: lead ? radii.lg : radii.md,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: palette.border,
        padding: 2,
        backgroundColor: palette.bgSoft,
      }}
    >
      {photo ? (
        <AccessibleImage
          key={photo.uri}
          decorative
          source={{ uri: photo.uri }}
          contentFit="contain"
          priority={lead ? "high" : "normal"}
          transition={transition}
          onError={() => {
            if (index + 1 === media.length && photo.illustration) onExhausted();
            setIndex(index + 1);
          }}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <AppText variant="h2" tone="secondary">
          #{rank}
        </AppText>
      )}
    </View>
  );
}

// Home supplies the ranked, eligible rows (Option A: Lead #1 hero + 2 compact rows).
// Never replace a pick just because another dish has a photo, or pad a sparse result to reach three.
export function TopPicksHeroCard({
  mealLabel,
  bites,
  dishById,
  reasonByDishId,
  savedDishIds,
  onToggleSave,
  openStatusByVenueId,
  activeDietaryLabels,
  isFocused = true,
  measureViewport,
  inspectRef,
  exposureScope,
  timing,
  read,
  onFirstVisible,
  onDishImpression,
  onOpenBite,
  onRefreshPicks,
}: TopPicksHeroCardProps) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const profile = useProfileStore((state) => state.profile);
  const reduceMotion = useReduceMotion();
  const { width, fontScale } = useWindowDimensions();
  const stack = fontScale > 1.35;
  const stackLead = stack || width < 375 || fontScale > 1.1;
  const picks = (
    openStatusByVenueId
      ? bites.filter((bite) => openStatusByVenueId.get(bite.venueId) !== "closed")
      : bites
  ).slice(0, 3);
  const [failedArt, setFailedArt] = useState<Record<number, string>>({});
  const markFailed = (rank: number, key: string) =>
    setFailedArt((previous) => ({ ...previous, [rank]: key }));
  const cardRef = useRef<View>(null);
  const rows = useRef<TopPickRowLayout[]>([]);
  const picksRef = useRef(picks);
  const slate = JSON.stringify(picks.map((pick) => pick.dishId));
  const prevSlateRef = useRef(slate);
  const [slateFade] = useState(() => new Animated.Value(1));
  const [slateShift] = useState(() => new Animated.Value(0));
  const [refreshingAck, setRefreshingAck] = useState(false);
  const [refreshTap, setRefreshTap] = useState(0);
  useLayoutEffect(() => {
    if (refreshTap && refreshingAck) timing?.acknowledged();
  }, [refreshTap, refreshingAck, timing]);
  const ackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readRef = useRef(read);
  const firstVisibleRef = useRef(onFirstVisible);
  const onDishImpressionRef = useRef(onDishImpression);
  useLayoutEffect(() => {
    picksRef.current = picks;
    readRef.current = read;
    firstVisibleRef.current = onFirstVisible;
    onDishImpressionRef.current = onDishImpression;
  });

  useEffect(() => {
    return () => {
      if (ackTimerRef.current) clearTimeout(ackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (prevSlateRef.current === slate) return;
    prevSlateRef.current = slate;
    if (reduceMotion) {
      slateFade.setValue(1);
      slateShift.setValue(0);
      return;
    }
    slateFade.setValue(0.92);
    slateShift.setValue(4);
    const anim = Animated.parallel([
      Animated.timing(slateFade, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(slateShift, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [slate, reduceMotion, slateFade, slateShift]);

  useLayoutEffect(() => {
    if (!isFocused || !inspectRef || !measureViewport || !picksRef.current.length) return;
    let active = AppState.currentState === "active";
    let generation = 0;
    const dwell = createTopPickDwellTracker(
      inspect,
      (position) => {
        const bite = picksRef.current[position];
        if (bite) onDishImpressionRef.current?.(bite, position);
      },
      (at) => firstVisibleRef.current?.(at),
    );
    function inspect() {
      if (!active) return;
      const request = ++generation;
      measureViewport?.((top, bottom) => {
        if (generation !== request) return;
        cardRef.current?.measureInWindow?.((_, cardTop, width, height) => {
          if (generation !== request) return;
          if (!(width > 0 && height > 0 && bottom > top)) return dwell.interrupt();
          const lead = rows.current[0];
          if (lead && halfVisible(lead.y + cardTop, lead.height, top, bottom)) {
            timing?.leadVisible(slate, readRef.current);
          }
          dwell.inspect(
            picksRef.current.map((_, i) => rows.current[i]),
            top - cardTop,
            bottom - cardTop,
          );
        });
      });
    }
    inspectRef.current = inspect;
    const subscription = AppState.addEventListener("change", (state) => {
      active = state === "active";
      generation++;
      dwell.interrupt();
      if (active) inspect();
    });
    inspect();
    return () => {
      active = false;
      generation++;
      inspectRef.current = null;
      dwell.interrupt();
      subscription.remove();
    };
  }, [isFocused, inspectRef, measureViewport, slate, exposureScope, timing]);

  if (!picks.length) return null;

  const title = picks.length === 1 ? "Your pick" : `Your top ${picks.length}`;
  const dietaryContext =
    activeDietaryLabels && activeDietaryLabels.length > 0
      ? `Filtered: ${activeDietaryLabels.join(", ")}`
      : undefined;
  const imgTransition = reduceMotion ? 0 : 120;

  const handleRefresh = () => {
    if (!onRefreshPicks) return;
    timing?.tapped(slate);
    if (timing) setRefreshTap((n) => n + 1);
    setRefreshingAck(true);
    if (ackTimerRef.current) clearTimeout(ackTimerRef.current);
    ackTimerRef.current = setTimeout(() => setRefreshingAck(false), 300);
    onRefreshPicks(picks.map((bite) => bite.dishId));
  };

  const recordLayout = (position: number, y: number, height: number) => {
    rows.current[position] = { y, height };
    inspectRef?.current?.();
  };

  const lead = picks[0]!;
  const leadDish = dishById.get(lead.dishId);
  const leadName = displayDishName(lead.dishName);
  const leadMedia = pickMedia(lead, leadDish);
  const leadKey = JSON.stringify([lead.dishId, leadMedia]);
  const leadIllustration = leadMedia[0]?.illustration && failedArt[1] !== leadKey;
  const leadPrice = formatDishPrice({ price: lead.price, priceRange: leadDish?.priceRange ?? "" });
  const leadMetres = lead.distanceMeters;
  const leadDistance =
    leadMetres !== undefined && Number.isFinite(leadMetres) && leadMetres >= 0
      ? `Within ${Math.max(1, Math.ceil(leadMetres))} m`
      : undefined;
  const leadOpen = openStatusByVenueId?.get(lead.venueId) === "open";
  const leadReason = reasonByDishId?.get(lead.dishId) ?? pickReason(leadDish, profile);
  const leadSaved = Boolean(savedDishIds?.has(lead.dishId));
  return (
    <View
      ref={cardRef}
      collapsable={false}
      onLayout={() => inspectRef?.current?.()}
      testID="home-top-picks-hero"
      style={[
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: 1,
          paddingHorizontal: spacing[3],
          paddingTop: spacing[3],
          paddingBottom: spacing[1],
        },
        componentCornerCurve,
      ]}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: spacing[2],
          marginBottom: spacing[2.5],
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="h2" accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail">
            {title} for {mealLabel.toLowerCase()}
          </AppText>
          <AppText variant="bodySmall" tone="secondary" numberOfLines={1} ellipsizeMode="tail">
            Within 1 km{dietaryContext ? ` · ${dietaryContext}` : ""}
          </AppText>
        </View>
        {onRefreshPicks ? (
          <PressableScale
            testID="top-picks-refresh"
            accessibilityRole="button"
            accessibilityLabel="Refresh meal picks within 1 km"
            accessibilityState={{ busy: refreshingAck }}
            haptic
            onPress={handleRefresh}
            style={{
              minHeight: 44,
              minWidth: 44,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: palette.bgSoft,
              borderRadius: radii.pill,
              opacity: refreshingAck ? 0.65 : 1,
            }}
          >
            <AppSymbol
              name="retry"
              size={20}
              color={refreshingAck ? palette.textMuted : palette.orangeText}
            />
          </PressableScale>
        ) : null}
      </View>

      {/* Lead #1 recommendation (Option A hero photo + evidence-backed reason + optional sibling save button) */}
      <Animated.View style={{ opacity: slateFade, transform: [{ translateY: slateShift }] }}>
        <View
          onLayout={(e) => {
            const { y, height } = e.nativeEvent.layout;
            recordLayout(0, y, height);
          }}
          style={{ paddingBottom: spacing[3], gap: spacing[2.5] }}
        >
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing[2] }}>
            <PressableScale
              testID={`top-picks-dish-${lead.dishId}`}
              accessibilityRole="button"
              accessibilityLabel={[
                `Pick 1 of ${picks.length}`,
                leadName,
                lead.venueName,
                leadPrice,
                leadDistance,
                leadOpen ? "Open" : undefined,
                leadReason,
                leadIllustration ? "Includes illustration" : undefined,
              ]
                .filter(Boolean)
                .join(", ")}
              accessibilityHint="Opens dish details"
              onPress={() => onOpenBite(lead)}
              style={{
                flex: 1,
                minWidth: 0,
                gap: spacing[2.5],
                flexDirection: stackLead ? "column" : "row",
                alignItems: stackLead ? "stretch" : "center",
              }}
            >
              {leadMedia.length ? (
                <PickPhoto
                  key={leadKey}
                  exhausted={failedArt[1] === leadKey}
                  onExhausted={() => markFailed(1, leadKey)}
                  media={leadMedia}
                  rank={1}
                  stacked={stackLead}
                  transition={imgTransition}
                />
              ) : null}
              <View style={{ flex: stackLead ? undefined : 1, minWidth: 0, gap: spacing[0.5] }}>
                {leadIllustration ? (
                  <AppText variant="bodySmall" tone="secondary">
                    Illustration
                  </AppText>
                ) : null}
                <AppText variant="h3" style={{ fontWeight: "800" }}>
                  {leadName}
                </AppText>
                <AppText variant="bodySmall" tone="secondary">
                  {lead.venueName}
                </AppText>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "baseline",
                    flexWrap: "wrap",
                    columnGap: spacing[1.5],
                  }}
                >
                  <AppText variant="bodySmallBold" style={HOME_PRICE_STYLE}>
                    {leadPrice}
                  </AppText>
                  {leadDistance ? (
                    <>
                      <AppText variant="bodySmall" tone="secondary" accessibilityElementsHidden>
                        ·
                      </AppText>
                      <AppText variant="bodySmall" tone="secondary">
                        {leadDistance}
                      </AppText>
                    </>
                  ) : null}
                  {leadOpen ? (
                    <>
                      <AppText variant="bodySmall" tone="secondary" accessibilityElementsHidden>
                        ·
                      </AppText>
                      <AppText
                        testID={`top-picks-open-${lead.dishId}`}
                        variant="bodySmallBold"
                        tone="secondary"
                      >
                        Open
                      </AppText>
                    </>
                  ) : null}
                </View>
                {leadReason ? (
                  <AppText
                    variant="bodySmallBold"
                    numberOfLines={2}
                    ellipsizeMode="tail"
                    style={{ color: palette.orangeText }}
                  >
                    {leadReason}
                  </AppText>
                ) : null}
              </View>
            </PressableScale>
            {onToggleSave ? (
              <PressableScale
                testID={`top-picks-save-${lead.dishId}`}
                accessibilityRole="button"
                accessibilityLabel={
                  leadSaved ? `Remove ${leadName} from saved` : `Save ${leadName}`
                }
                accessibilityState={{ selected: leadSaved }}
                haptic
                onPress={() => onToggleSave(lead, leadDish)}
                style={{
                  alignSelf: "flex-end",
                  minHeight: 44,
                  minWidth: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: radii.pill,
                  backgroundColor: palette.bgSoft,
                }}
              >
                <AppSymbol
                  name={leadSaved ? "saved" : "save"}
                  size={20}
                  color={leadSaved ? palette.orangeText : palette.textSecondary}
                />
              </PressableScale>
            ) : null}
          </View>
        </View>

        {/* Compact rows #2 and #3 */}
        {picks.slice(1).map((bite, offset) => {
          const index = offset + 1;
          const dish = dishById.get(bite.dishId);
          const name = displayDishName(bite.dishName);
          const media = pickMedia(bite, dish);
          const mediaKey = JSON.stringify([bite.dishId, media]);
          const illustration = media[0]?.illustration && failedArt[index + 1] !== mediaKey;
          const price = formatDishPrice({ price: bite.price, priceRange: dish?.priceRange ?? "" });
          const metres = bite.distanceMeters;
          const distance =
            metres !== undefined && Number.isFinite(metres) && metres >= 0
              ? `Within ${Math.max(1, Math.ceil(metres))} m`
              : undefined;
          const isOpen = openStatusByVenueId?.get(bite.venueId) === "open";
          const reason = reasonByDishId?.get(bite.dishId) ?? pickReason(dish, profile);
          const saved = Boolean(savedDishIds?.has(bite.dishId));

          return (
            <View
              key={bite.dishId}
              onLayout={(e) => {
                const { y, height } = e.nativeEvent.layout;
                recordLayout(index, y, height);
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing[1.5],
                borderTopWidth: StyleSheet.hairlineWidth,
                borderColor: palette.border,
              }}
            >
              <PressableScale
                testID={`top-picks-dish-${bite.dishId}`}
                accessibilityRole="button"
                accessibilityLabel={[
                  `Pick ${index + 1} of ${picks.length}`,
                  name,
                  bite.venueName,
                  price,
                  distance,
                  isOpen ? "Open" : undefined,
                  reason,
                  illustration ? "Includes illustration" : undefined,
                ]
                  .filter(Boolean)
                  .join(", ")}
                accessibilityHint="Opens dish details"
                onPress={() => onOpenBite(bite)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  flexDirection: stack ? "column" : "row",
                  alignItems: stack ? "stretch" : "center",
                  minHeight: 56,
                  gap: spacing[2.5],
                  paddingVertical: spacing[2.5],
                }}
              >
                <PickPhoto
                  key={mediaKey}
                  exhausted={failedArt[index + 1] === mediaKey}
                  onExhausted={() => markFailed(index + 1, mediaKey)}
                  media={media}
                  rank={index + 1}
                  stacked={stack && !!media.length}
                  transition={imgTransition}
                />
                <View style={{ flex: stack ? undefined : 1, minWidth: 0, gap: spacing[0.5] }}>
                  {illustration ? (
                    <AppText variant="bodySmall" tone="secondary">
                      Illustration
                    </AppText>
                  ) : null}
                  <AppText
                    variant="bodyBold"
                    numberOfLines={2}
                    ellipsizeMode="tail"
                    style={{ fontWeight: "800" }}
                  >
                    {name}
                  </AppText>
                  <AppText
                    variant="bodySmall"
                    tone="secondary"
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {bite.venueName}
                  </AppText>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "baseline",
                      flexWrap: "wrap",
                      columnGap: spacing[1.5],
                    }}
                  >
                    <AppText variant="bodySmallBold" style={HOME_PRICE_STYLE}>
                      {price}
                    </AppText>
                    {distance ? (
                      <>
                        <AppText variant="bodySmall" tone="secondary" accessibilityElementsHidden>
                          ·
                        </AppText>
                        <AppText variant="bodySmall" tone="secondary">
                          {distance}
                        </AppText>
                      </>
                    ) : null}
                    {isOpen ? (
                      <>
                        <AppText variant="bodySmall" tone="secondary" accessibilityElementsHidden>
                          ·
                        </AppText>
                        <AppText variant="bodySmallBold" tone="secondary">
                          Open
                        </AppText>
                      </>
                    ) : null}
                  </View>
                  {reason ? (
                    <AppText
                      variant="bodySmallBold"
                      numberOfLines={2}
                      ellipsizeMode="tail"
                      style={{ color: palette.orangeText }}
                    >
                      {reason}
                    </AppText>
                  ) : null}
                </View>
                {!stack ? (
                  <AppSymbol
                    name="chevronRight"
                    size={16}
                    color={palette.textMuted}
                    testID={`top-picks-chevron-${bite.dishId}`}
                  />
                ) : null}
              </PressableScale>
              {onToggleSave ? (
                <PressableScale
                  testID={`top-picks-save-${bite.dishId}`}
                  accessibilityRole="button"
                  accessibilityLabel={saved ? `Remove ${name} from saved` : `Save ${name}`}
                  accessibilityState={{ selected: saved }}
                  haptic
                  onPress={() => onToggleSave(bite, dish)}
                  style={{
                    minHeight: 44,
                    minWidth: 44,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: radii.pill,
                    backgroundColor: palette.bgSoft,
                  }}
                >
                  <AppSymbol
                    name={saved ? "saved" : "save"}
                    size={20}
                    color={saved ? palette.orangeText : palette.textSecondary}
                  />
                </PressableScale>
              ) : null}
            </View>
          );
        })}
      </Animated.View>
    </View>
  );
}
