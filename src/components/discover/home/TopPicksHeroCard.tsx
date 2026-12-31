import { useEffect, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { HOME_PRICE_STYLE } from "@/components/discover/home/homeLayout";
import { AccessibleImage, AppSymbol, AppText, PressableScale } from "@/components/ui";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { displayDishName } from "@/features/discover/displayDishName";
import { TOP_PICK_DWELL_MS } from "@/features/discover/topPicksFeedback";
import { useReduceMotion } from "@/hooks/useReduceMotion";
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
  /** Saved dish IDs for the Lead #1 heart toggle. */
  savedDishIds?: ReadonlySet<string>;
  onToggleSave?: (bite: Bite, dish?: DishDetail) => void;
  /** Verified venue open states; "Open" renders only when explicitly "open". */
  openStatusByVenueId?: ReadonlyMap<string, "open" | "unknown" | "closed">;
  /** Optional concise dietary filter context shown under "Within 1 km". */
  activeDietaryLabels?: readonly string[];
  /** Tracks per-dish visibility only while the host screen is focused. */
  isFocused?: boolean;
  /** Optional viewport metrics for individual-row intersection tracking. */
  viewportHeight?: number;
  scrollOffsetY?: number;
  sectionOffsetY?: number;
  /** Fired once per dish after it remains individually visible for TOP_PICK_DWELL_MS (2s). */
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
  viewportHeight,
  scrollOffsetY,
  sectionOffsetY,
  onDishImpression,
  onOpenBite,
  onRefreshPicks,
}: TopPicksHeroCardProps) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const profile = useProfileStore((state) => state.profile);
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const stack = fontScale > 1.35;
  const compactThumbSize = 56;
  const picks = bites.slice(0, 3);
  const [rowLayouts, setRowLayouts] = useState<Record<string, { y: number; height: number }>>({});
  const [refreshingAck, setRefreshingAck] = useState(false);
  const ackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDishImpressionRef = useRef(onDishImpression);
  const impressedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    onDishImpressionRef.current = onDishImpression;
  }, [onDishImpression]);

  useEffect(() => {
    return () => {
      if (ackTimerRef.current) clearTimeout(ackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isFocused || !onDishImpressionRef.current || picks.length === 0) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const hasViewport =
      typeof viewportHeight === "number" &&
      viewportHeight > 0 &&
      typeof scrollOffsetY === "number" &&
      typeof sectionOffsetY === "number";

    picks.forEach((bite, index) => {
      if (impressedRef.current.has(bite.dishId)) return;
      if (hasViewport) {
        const layout = rowLayouts[bite.dishId];
        if (!layout || layout.height <= 0) return;
        const rowTop = sectionOffsetY + layout.y;
        const rowBottom = rowTop + layout.height;
        const viewTop = scrollOffsetY;
        const viewBottom = scrollOffsetY + viewportHeight;
        const visiblePx = Math.min(rowBottom, viewBottom) - Math.max(rowTop, viewTop);
        if (visiblePx < layout.height * 0.5) return;
      }
      const timer = setTimeout(() => {
        if (impressedRef.current.has(bite.dishId)) return;
        impressedRef.current.add(bite.dishId);
        onDishImpressionRef.current?.(bite, index);
      }, TOP_PICK_DWELL_MS);
      timers.push(timer);
    });

    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [isFocused, picks, rowLayouts, scrollOffsetY, sectionOffsetY, viewportHeight]);

  if (!picks.length) return null;

  const title = picks.length === 1 ? "Your pick" : `Your top ${picks.length}`;
  const dietaryContext =
    activeDietaryLabels && activeDietaryLabels.length > 0
      ? `Filtered: ${activeDietaryLabels.join(", ")}`
      : undefined;
  const imgTransition = reduceMotion ? 0 : 120;

  const handleRefresh = () => {
    if (!onRefreshPicks) return;
    setRefreshingAck(true);
    if (ackTimerRef.current) clearTimeout(ackTimerRef.current);
    ackTimerRef.current = setTimeout(() => setRefreshingAck(false), 300);
    onRefreshPicks(picks.map((bite) => bite.dishId));
  };

  const recordLayout = (dishId: string, y: number, height: number) => {
    setRowLayouts((prev) => {
      const cur = prev[dishId];
      if (cur && Math.abs(cur.y - y) < 2 && Math.abs(cur.height - height) < 2) {
        return prev;
      }
      return { ...prev, [dishId]: { y, height } };
    });
  };

  const lead = picks[0]!;
  const leadDish = dishById.get(lead.dishId);
  const leadName = displayDishName(lead.dishName);
  const leadPhoto =
    sanitizeCatalogImageUrl(lead.photoUrl) ?? sanitizeCatalogImageUrl(leadDish?.imageUrl);
  const leadPrice = formatDishPrice({ price: lead.price, priceRange: leadDish?.priceRange ?? "" });
  const leadMetres = lead.distanceMeters;
  const leadDistance =
    leadMetres !== undefined && Number.isFinite(leadMetres) && leadMetres >= 0
      ? `Within ${Math.max(1, Math.ceil(leadMetres))} m`
      : undefined;
  const leadOpen = openStatusByVenueId?.get(lead.venueId) === "open";
  const leadReason = reasonByDishId?.get(lead.dishId) ?? pickReason(leadDish, profile);
  const leadSaved = Boolean(savedDishIds?.has(lead.dishId));
  const fallbackLarge = <AppSymbol name="noPhoto" size={32} color={palette.textSecondary} />;
  const fallbackSmall = <AppSymbol name="noPhoto" size={20} color={palette.textSecondary} />;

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
          <AppText variant="h2" accessibilityRole="header" numberOfLines={2} ellipsizeMode="tail">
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
      <View
        onLayout={(e) => {
          const { y, height } = e.nativeEvent.layout;
          recordLayout(lead.dishId, y, height);
        }}
        style={{ paddingBottom: spacing[3], gap: spacing[2.5] }}
      >
        <View>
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
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityHint="Opens dish details"
            onPress={() => onOpenBite(lead)}
            style={{ gap: spacing[2.5] }}
          >
            <View
              style={{
                width: "100%",
                aspectRatio: 16 / 10,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                borderRadius: radii.lg,
                backgroundColor: palette.bgSoft,
              }}
            >
              {leadPhoto ? (
                <AccessibleImage
                  decorative
                  source={{ uri: leadPhoto }}
                  contentFit="cover"
                  priority="high"
                  transition={imgTransition}
                  fallback={fallbackLarge}
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                fallbackLarge
              )}
            </View>
            {/* The text leaves room for the save button, which sits beside it at the bottom right. */}
            <View style={{ gap: spacing[0.5], paddingRight: onToggleSave ? 44 + spacing[2] : 0 }}>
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
              accessibilityLabel={leadSaved ? `Remove ${leadName} from saved` : `Save ${leadName}`}
              accessibilityState={{ selected: leadSaved }}
              haptic
              onPress={() => onToggleSave(lead, leadDish)}
              style={{
                position: "absolute",
                right: 0,
                bottom: 0,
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
        const photo =
          sanitizeCatalogImageUrl(bite.photoUrl) ?? sanitizeCatalogImageUrl(dish?.imageUrl);
        const price = formatDishPrice({ price: bite.price, priceRange: dish?.priceRange ?? "" });
        const metres = bite.distanceMeters;
        const distance =
          metres !== undefined && Number.isFinite(metres) && metres >= 0
            ? `Within ${Math.max(1, Math.ceil(metres))} m`
            : undefined;
        const isOpen = openStatusByVenueId?.get(bite.venueId) === "open";
        const reason = reasonByDishId?.get(bite.dishId) ?? pickReason(dish, profile);

        return (
          <PressableScale
            key={bite.dishId}
            testID={`top-picks-dish-${bite.dishId}`}
            accessibilityRole="button"
            onLayout={(e) => {
              const { y, height } = e.nativeEvent.layout;
              recordLayout(bite.dishId, y, height);
            }}
            accessibilityLabel={[
              `Pick ${index + 1} of ${picks.length}`,
              name,
              bite.venueName,
              price,
              distance,
              isOpen ? "Open" : undefined,
              reason,
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityHint="Opens dish details"
            onPress={() => onOpenBite(bite)}
            style={{
              flexDirection: stack ? "column" : "row",
              alignItems: stack ? "stretch" : "center",
              minHeight: 56,
              gap: spacing[2.5],
              paddingVertical: spacing[2.5],
              borderTopWidth: StyleSheet.hairlineWidth,
              borderColor: palette.border,
            }}
          >
            <View
              style={{
                width: stack ? "100%" : compactThumbSize,
                height: stack ? compactThumbSize * 2 : compactThumbSize,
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
                  priority="normal"
                  transition={imgTransition}
                  fallback={fallbackSmall}
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                fallbackSmall
              )}
            </View>
            <View style={{ flex: stack ? undefined : 1, minWidth: 0, gap: spacing[0.5] }}>
              <AppText
                variant="bodyBold"
                numberOfLines={2}
                ellipsizeMode="tail"
                style={{ fontWeight: "800" }}
              >
                {name}
              </AppText>
              <AppText variant="bodySmall" tone="secondary" numberOfLines={1} ellipsizeMode="tail">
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
                  numberOfLines={1}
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
        );
      })}
    </View>
  );
}
