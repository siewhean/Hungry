import React, { useState, useCallback, useEffect, useRef } from "react";
import { View, StyleSheet, Pressable } from "react-native";
import { ArrowRight, Plus, Calendar, Target, BarChart2, X } from "@/components/ui/appSymbolIcons";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  AppSymbol,
  AppText,
  Button,
  IconButton,
  FilterChipRail,
  InlineBanner,
  Screen,
  Skeleton,
  EmptyState,
  Badge,
} from "@/components/ui";
import type { BadgeTone } from "@/components/ui/badgeTones";
import { useHungryTheme } from "@/theme";
import { useMerchantStore, getActiveOutlet } from "@/store/useMerchantStore";
import { getHungryService } from "@/lib/services/serviceProvider";
import { reportError } from "@/lib/monitoring/reportError";
import { useMerchantDialog } from "@/features/merchant/useMerchantDialog";
import { formatPromotionRange } from "@/features/merchant/dateRange";
import type { MerchantPromotion, PromotionStatus } from "@/types/domain";
import type { MerchantTabParamList } from "@/app/navigation/navigationTypes";
import {
  getPromotionPricing,
  resolvePromotionRuntimeStatus,
} from "@/features/merchant/merchantReadiness";

type NavigationProp = NativeStackNavigationProp<MerchantTabParamList, "PromotionList">;

const PROMOTION_FILTER_OPTIONS: { id: PromotionStatus; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "scheduled", label: "Scheduled" },
  { id: "draft", label: "Drafts" },
  { id: "ended", label: "Ended" },
];

function getPromotionStatusTone(status: PromotionStatus): BadgeTone {
  switch (status) {
    case "active":
      return "success";
    case "scheduled":
      return "info";
    case "draft":
      return "neutral";
    case "ended":
      return "neutral";
    default:
      return "neutral";
  }
}

export function PromotionListScreen() {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavigationProp>();
  const activeOutlet = useMerchantStore(getActiveOutlet);
  const { showAlert, dialog } = useMerchantDialog();

  const [promotions, setPromotions] = useState<MerchantPromotion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PromotionStatus>("active");
  const updateOutletProfile = useMerchantStore((state) => state.updateOutletProfile);
  const [isGoingLive, setIsGoingLive] = useState(false);

  // Promotions only reach diners while the stall is shown on Hungry (is_live).
  const handleGoLive = async () => {
    if (!activeOutlet) return;
    setIsGoingLive(true);
    try {
      const updated = await getHungryService().merchant.updateBusinessProfile(activeOutlet.id, {
        isLive: true,
      });
      updateOutletProfile(activeOutlet.id, updated);
    } catch (e) {
      reportError(e, { screen: "PromotionList", action: "show_on_hungry" });
      showAlert("Could not show your stall", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setIsGoingLive(false);
    }
  };

  // Only the newest load may write, and one outlet's promotions never show under another.
  const latestRequestId = useRef(0);
  const outletId = activeOutlet?.id;
  useEffect(() => {
    latestRequestId.current += 1;
    setPromotions([]);
    setError(null);
  }, [outletId]);

  const loadPromotions = useCallback(async () => {
    const requestId = ++latestRequestId.current;
    if (!outletId) {
      setPromotions([]);
      setIsLoading(false);
      return;
    }
    setError(null);
    setIsLoading(true);
    try {
      const data = await getHungryService().merchant.getPromotions(outletId);
      if (requestId !== latestRequestId.current) return;
      setPromotions(data);
    } catch (e) {
      if (requestId !== latestRequestId.current) return;
      reportError(e, { screen: "PromotionList", action: "load_promotions" });
      setError(e instanceof Error ? e.message : "Failed to load promotions.");
    } finally {
      if (requestId === latestRequestId.current) setIsLoading(false);
    }
  }, [outletId]);

  // One fetch per focus (this also covers the first time the screen opens).
  useFocusEffect(
    useCallback(() => {
      void loadPromotions();
    }, [loadPromotions]),
  );

  if (error) {
    return (
      <Screen title="Promotions">
        <EmptyState
          title="Failed to load promotions"
          body="Your promotions list is unavailable right now."
          icon={<X size={40} color={palette.error} />}
          errorMessage={error}
          sendErrorContext="Promotion list"
          ctaLabel="Retry"
          onPress={loadPromotions}
        />
      </Screen>
    );
  }

  const promotionsWithRuntimeStatus = promotions.map((promotion) => ({
    ...promotion,
    status: resolvePromotionRuntimeStatus(promotion),
  }));
  const filteredPromotions = promotionsWithRuntimeStatus.filter((p) => p.status === filter);

  return (
    <Screen
      title="Promotions"
      headerRight={
        <IconButton
          accessibilityLabel="Create promotion"
          icon={<Plus size={24} color={palette.orange} />}
          onPress={() => navigation.navigate("PromotionBuilder")}
        />
      }
    >
      <View style={{ gap: spacing[4], width: "100%" }}>
        {activeOutlet && !activeOutlet.isLive ? (
          <View style={{ gap: spacing[2] }}>
            <InlineBanner
              tone="warning"
              message="Not visible to diners: your stall is hidden, so no promotion shows until you turn on Show on Hungry."
            />
            <Button
              label={isGoingLive ? "Turning on..." : "Show on Hungry"}
              variant="secondary"
              fullWidth
              disabled={isGoingLive}
              onPress={() => void handleGoLive()}
            />
          </View>
        ) : null}
        {/* Filters */}
        <FilterChipRail
          options={PROMOTION_FILTER_OPTIONS}
          selectedId={filter}
          onSelect={setFilter}
          gap={spacing[2]}
        />

        <View style={{ gap: spacing[4], paddingBottom: insets.bottom + spacing[16] }}>
          {isLoading && promotions.length === 0 ? (
            <View style={{ gap: spacing[3] }}>
              <Skeleton width="100%" height={120} borderRadius={componentRadii.card} />
              <Skeleton width="100%" height={120} borderRadius={componentRadii.card} />
            </View>
          ) : filteredPromotions.length === 0 && !isLoading ? (
            <View
              style={[
                styles.emptyContainer,
                { paddingTop: spacing[8], paddingHorizontal: spacing[8] },
              ]}
            >
              <View
                style={[
                  styles.emptyIcon,
                  { backgroundColor: palette.bgSoft, borderRadius: componentRadii.iconButton },
                ]}
              >
                <Target size={40} color={palette.textMuted} />
              </View>
              <AppText variant="bodyBold" style={{ marginTop: spacing[4] }}>
                No {filter} promotions
              </AppText>
              <AppText
                variant="bodySmall"
                tone="muted"
                style={{ textAlign: "center", marginTop: spacing[1] }}
              >
                Create a promotion to attract more customers and boost your sales.
              </AppText>
              <Button
                label="Create promotion"
                variant="primary"
                style={{ marginTop: spacing[4] }}
                onPress={() => navigation.navigate("PromotionBuilder")}
              />
            </View>
          ) : (
            filteredPromotions.map((promo) => {
              const pricing = getPromotionPricing(promo);
              return (
                <Pressable
                  key={promo.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit promotion ${promo.title}, ${promo.status}`}
                  onPress={() => navigation.navigate("PromotionBuilder", { promotionId: promo.id })}
                  style={[
                    styles.promoCard,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderRadius: componentRadii.card,
                      padding: spacing[4],
                    },
                  ]}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      marginBottom: spacing[3],
                    }}
                  >
                    <View style={{ flex: 1, paddingRight: spacing[3] }}>
                      <AppText variant="bodyBold">{promo.title}</AppText>
                      <AppText
                        variant="bodySmall"
                        tone="muted"
                        numberOfLines={2}
                        style={{ marginTop: 2 }}
                      >
                        {promo.description}
                      </AppText>
                    </View>
                    <Badge
                      label={promo.status.charAt(0).toUpperCase() + promo.status.slice(1)}
                      tone={getPromotionStatusTone(promo.status)}
                    />
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      gap: spacing[3],
                      marginBottom: promo.analytics ? spacing[4] : 0,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Calendar size={14} color={palette.textSecondary} />
                      <AppText variant="micro" tone="muted">
                        {formatPromotionRange(promo.startDate, promo.endDate)}
                      </AppText>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Target size={14} color={palette.textSecondary} />
                      <AppText variant="micro" tone="muted">
                        {promo.promotionItemType === "existing_menu_item"
                          ? "Menu item promotion"
                          : "New promotional item"}
                      </AppText>
                    </View>
                  </View>

                  {pricing.originalPrice !== undefined && pricing.finalPrice !== undefined ? (
                    <View
                      accessible
                      accessibilityLabel={`S$${pricing.originalPrice.toFixed(2)} to S$${pricing.finalPrice.toFixed(2)}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing[2],
                        marginBottom: spacing[3],
                      }}
                    >
                      <AppText variant="bodySmallBold">
                        S${pricing.originalPrice.toFixed(2)}
                      </AppText>
                      <AppSymbol
                        name="arrow.right"
                        fallback={ArrowRight}
                        size={14}
                        color={palette.textSecondary}
                      />
                      <AppText variant="bodySmallBold">S${pricing.finalPrice.toFixed(2)}</AppText>
                    </View>
                  ) : pricing.label ? (
                    <AppText variant="bodySmallBold" style={{ marginBottom: spacing[3] }}>
                      {pricing.label}
                    </AppText>
                  ) : null}

                  {promo.analytics && (
                    <View
                      style={[
                        styles.analyticsBox,
                        {
                          backgroundColor: palette.bgSoft,
                          borderRadius: componentRadii.card,
                          padding: spacing[3],
                        },
                      ]}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          marginBottom: spacing[2],
                        }}
                      >
                        <BarChart2 size={14} color={palette.textSecondary} />
                        <AppText variant="bodySmallBold" tone="muted">
                          Performance
                        </AppText>
                      </View>
                      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                        <View style={styles.statItem}>
                          <AppText variant="bodyBold">{promo.analytics.impressions}</AppText>
                          <AppText variant="micro" tone="muted">
                            Views
                          </AppText>
                        </View>
                        <View style={styles.statItem}>
                          <AppText variant="bodyBold">{promo.analytics.clicks}</AppText>
                          <AppText variant="micro" tone="muted">
                            Clicks
                          </AppText>
                        </View>
                        <View style={styles.statItem}>
                          <AppText variant="bodyBold">{promo.analytics.saves}</AppText>
                          <AppText variant="micro" tone="muted">
                            Saves
                          </AppText>
                        </View>
                        <View style={styles.statItem}>
                          <AppText variant="bodyBold">{promo.analytics.profileVisits}</AppText>
                          <AppText variant="micro" tone="muted">
                            Visits
                          </AppText>
                        </View>
                      </View>
                    </View>
                  )}
                </Pressable>
              );
            })
          )}
        </View>
      </View>
      {dialog}
    </Screen>
  );
}

const styles = StyleSheet.create({
  promoCard: {
    borderWidth: 1,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
  },
  emptyIcon: {
    width: 80,
    height: 80,
    alignItems: "center",
    justifyContent: "center",
  },
  analyticsBox: {},
  statItem: {
    alignItems: "center",
    flex: 1,
  },
});
