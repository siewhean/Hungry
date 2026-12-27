import React, { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, View, StyleSheet, ScrollView } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  TrendingUp,
  Star,
  Users,
  Clock,
  Flame,
  X,
} from "@/components/ui/appSymbolIcons";

import { AppSymbol, AppText, Screen, FilterChipRail, Skeleton, EmptyState } from "@/components/ui";
import { useHungryTheme } from "@/theme";
import { useMerchantStore, getActiveOutlet } from "@/store/useMerchantStore";
import { getHungryService } from "@/lib/services/serviceProvider";
import { reportError } from "@/lib/monitoring/reportError";
import { getDataTrustDisclosure } from "@/lib/services/dataTrustDisclosure";
import {
  formatAverageRating,
  formatRatingChange,
  formatReviewCountLabel,
} from "@/features/merchant/merchantReadiness";
import { trackMerchantEvent } from "@/features/merchant/merchantTracking";
import { DailyBarChart } from "@/components/merchant/DailyBarChart";
import { PeakHoursChart } from "@/components/merchant/PeakHoursChart";
import { formatCount, formatShare } from "@/features/merchant/performanceFormat";
import type { MerchantAnalytics, MerchantDailyPoint } from "@/types/domain";

type AnalyticsRange = "today" | "7d" | "30d";
type DetailKey = "funnel" | "hours";

const SCREEN_TITLE = "Performance";

const ANALYTICS_RANGE_OPTIONS: { id: AnalyticsRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
];

function formatDelta(current: number, previous: number) {
  if (previous <= 0) {
    return current > 0 ? "New" : "0%";
  }

  const change = ((current - previous) / previous) * 100;
  const value = Math.abs(change).toFixed(0);
  if (change > 0) return `+${value}%`;
  if (change < 0) return `-${value}%`;
  return "0%";
}

function formatSaveRate(saves: number, profileVisits: number) {
  if (profileVisits <= 0) return "0% save rate";
  return `${((saves / profileVisits) * 100).toFixed(1)}% save rate`;
}

/** Spoken form of a trend label, so the change is not carried by colour alone. */
function describeTrend(trend: string, inStars: boolean): string {
  const spoken = inStars && /^[+-]?\d/.test(trend) ? `${trend} stars` : trend;
  if (spoken.startsWith("+")) return `up ${spoken.slice(1)}`;
  if (spoken.startsWith("-")) return `down ${spoken.slice(1)}`;
  return spoken;
}

function SeeMoreButton({
  expanded,
  label,
  onPress,
}: {
  expanded: boolean;
  label: string;
  onPress: () => void;
}) {
  const { palette } = useHungryTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${expanded ? "Hide" : "See more"}: ${label}`}
      accessibilityState={{ expanded }}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      onPress={onPress}
      style={{ minHeight: 24, justifyContent: "center" }}
    >
      <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "800" }}>
        {expanded ? "Hide" : "See more"}
      </AppText>
    </Pressable>
  );
}

export function MerchantAnalyticsScreen() {
  const { componentRadii, palette, spacing, radii } = useHungryTheme();
  const activeOutlet = useMerchantStore(getActiveOutlet);
  const activeOutletId = activeOutlet?.id;

  const [analytics, setAnalytics] = useState<MerchantAnalytics | null>(null);
  const [dailySeries, setDailySeries] = useState<MerchantDailyPoint[] | null>(null);
  const [previousSeries, setPreviousSeries] = useState<MerchantDailyPoint[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const range: AnalyticsRange = useMerchantStore((state) => state.analyticsRange) ?? "7d";
  const setRange = useMerchantStore((state) => state.setAnalyticsRange);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<DetailKey | null>(null);
  // Only the newest request may write state: a slow earlier range must not overwrite this one.
  const latestRequestId = useRef(0);
  const analyticsDisclosure = getDataTrustDisclosure("merchantAnalytics");

  const loadAnalytics = useCallback(async () => {
    const requestId = latestRequestId.current + 1;
    latestRequestId.current = requestId;
    setError(null);
    setIsLoading(true);

    if (!activeOutletId) {
      setAnalytics(null);
      setError("No active outlet selected for analytics.");
      setIsLoading(false);
      return;
    }
    try {
      const merchant = getHungryService().merchant;
      // The chart is a bonus: if it cannot load, the numbers still show.
      const seriesRequest = (period: "current" | "previous") =>
        range === "today"
          ? Promise.resolve(null)
          : merchant.getDailySeries(activeOutletId, range, period).catch((e) => {
              reportError(e, {
                screen: "MerchantAnalytics",
                action: period === "current" ? "load_daily_series" : "load_previous_series",
              });
              return null;
            });
      const [data, series, before] = await Promise.all([
        merchant.getAnalytics(activeOutletId, range),
        seriesRequest("current"),
        seriesRequest("previous"),
      ]);
      if (requestId !== latestRequestId.current) return;
      setAnalytics(data);
      setDailySeries(series);
      setPreviousSeries(before);
    } catch (e) {
      if (requestId !== latestRequestId.current) return;
      reportError(e, { screen: "MerchantAnalytics", action: "load_analytics" });
      setError(e instanceof Error ? e.message : "Failed to load analytics.");
    } finally {
      if (requestId === latestRequestId.current) setIsLoading(false);
    }
  }, [activeOutletId, range]);

  // Refetch on focus so numbers are current after changes made elsewhere.
  useFocusEffect(
    useCallback(() => {
      void loadAnalytics();
    }, [loadAnalytics]),
  );

  const toggleDetail = (key: DetailKey) => setExpanded((current) => (current === key ? null : key));

  // These are four separate counts, not steps of one funnel (a diner can open the menu or a dish
  // many times in one visit): each bar is sized against the largest count and labelled with its own.
  const discoveryFunnel = useMemo(() => {
    if (!analytics) return [];
    const steps = [
      { label: "Profile visits", value: analytics.profileVisits, color: palette.orange },
      { label: "Menu views", value: analytics.menuViews, color: palette.info },
      { label: "Dish views", value: analytics.dishViews, color: palette.amber },
      { label: "Direction taps", value: analytics.directionTaps, color: palette.success },
    ];
    const max = Math.max(...steps.map((step) => step.value), 0);
    return steps.map((step) => ({ ...step, ratio: max > 0 ? step.value / max : 0 }));
  }, [analytics, palette.amber, palette.info, palette.orange, palette.success]);

  if (error) {
    return (
      <Screen title={SCREEN_TITLE} showBack={false}>
        <EmptyState
          title="Failed to load analytics"
          body="Your analytics data is unavailable at the moment."
          icon={<AppSymbol name="xmark" fallback={X} size={40} color={palette.error} />}
          errorMessage={error}
          sendErrorContext="Merchant analytics"
          ctaLabel="Retry"
          onPress={loadAnalytics}
        />
      </Screen>
    );
  }

  // Skeleton only on the first load; a range change keeps the last numbers on screen.
  if (!analytics) {
    return (
      <Screen title={SCREEN_TITLE} showBack={false}>
        <View style={{ gap: spacing[4] }}>
          <View style={{ flexDirection: "row", gap: spacing[2] }}>
            <Skeleton height={32} width={80} borderRadius={radii.pill} />
            <Skeleton height={32} width={80} borderRadius={radii.pill} />
            <Skeleton height={32} width={80} borderRadius={radii.pill} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}>
            <Skeleton height={100} width="47%" borderRadius={componentRadii.card} />
            <Skeleton height={100} width="47%" borderRadius={componentRadii.card} />
            <Skeleton height={100} width="47%" borderRadius={componentRadii.card} />
            <Skeleton height={100} width="47%" borderRadius={componentRadii.card} />
          </View>
          <Skeleton height={200} borderRadius={componentRadii.card} />
        </View>
      </Screen>
    );
  }

  const cardStyle = [
    styles.chartCard,
    {
      backgroundColor: palette.surface,
      borderColor: palette.border,
      borderRadius: componentRadii.card,
      padding: spacing[5],
    },
  ];
  const cardHeaderStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 8,
    marginBottom: spacing[4],
  };
  const detailText = (text: string) => (
    <AppText variant="bodySmall" tone="muted" style={{ marginTop: spacing[3] }}>
      {text}
    </AppText>
  );

  return (
    <Screen title={SCREEN_TITLE} showBack={false} scroll={false}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: spacing[12], gap: spacing[6] }}
      >
        {/* Range Selector */}
        <FilterChipRail
          options={ANALYTICS_RANGE_OPTIONS}
          selectedId={range}
          onSelect={(next) => {
            setRange(next);
            trackMerchantEvent("merchant_analytics_range_changed", activeOutletId, {
              surface: "performance",
              range: next,
            });
          }}
          gap={spacing[2]}
        />
        <AppText variant="micro" tone="muted" style={{ paddingHorizontal: spacing[1] }}>
          {isLoading ? "Updating… " : ""}
          {analyticsDisclosure}
        </AppText>

        <View style={{ gap: spacing[4] }}>
          {/* Key Metrics Grid */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}>
            <MetricCard
              label="Profile visits"
              value={formatCount(analytics.profileVisits)}
              trend={formatDelta(
                analytics.profileVisits,
                analytics.previousPeriodComparison.profileVisits,
              )}
              icon={<AppSymbol name="person.2" fallback={Users} size={16} color={palette.orange} />}
            />
            <MetricCard
              label="Menu views"
              value={formatCount(analytics.menuViews)}
              trend={formatDelta(analytics.menuViews, analytics.previousPeriodComparison.menuViews)}
              icon={
                <AppSymbol name="chart.bar" fallback={BarChart3} size={16} color={palette.info} />
              }
            />
            <MetricCard
              label="Avg rating"
              value={formatAverageRating(analytics.averageRating, analytics.reviewCount)}
              trend={formatRatingChange(
                analytics.averageRating,
                analytics.previousPeriodComparison.averageRating,
                analytics.reviewCount,
                analytics.previousPeriodComparison.reviewCount,
              )}
              trendInStars
              icon={
                <AppSymbol
                  name="star.fill"
                  fallback={Star}
                  filled
                  size={16}
                  color={palette.amber}
                />
              }
            />
            <MetricCard
              label="Saves"
              value={formatCount(analytics.saves)}
              trend={formatSaveRate(analytics.saves, analytics.profileVisits)}
              icon={
                <AppSymbol
                  name="chart.line.uptrend.xyaxis"
                  fallback={TrendingUp}
                  size={16}
                  color={palette.success}
                />
              }
            />
          </View>

          {/* Daily trend */}
          {dailySeries ? (
            <View style={cardStyle}>
              <View style={cardHeaderStyle}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <AppSymbol
                    name="chart.line.uptrend.xyaxis"
                    fallback={TrendingUp}
                    size={20}
                    color={palette.orange}
                  />
                  <AppText variant="bodyBold" accessibilityRole="header">
                    Profile visits by day
                  </AppText>
                </View>
              </View>
              <DailyBarChart series={dailySeries} previous={previousSeries} />
            </View>
          ) : range === "today" ? (
            <AppText variant="bodySmall" tone="muted" style={{ paddingHorizontal: spacing[1] }}>
              Choose 7 days or 30 days to see visits day by day.
            </AppText>
          ) : null}

          {/* How diners found you */}
          <View style={cardStyle}>
            <View style={cardHeaderStyle}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AppSymbol
                  name="chart.bar"
                  fallback={BarChart3}
                  size={20}
                  color={palette.ratingStar}
                />
                <AppText variant="bodyBold" accessibilityRole="header">
                  How diners found you
                </AppText>
              </View>
              <SeeMoreButton
                expanded={expanded === "funnel"}
                label="How diners found you"
                onPress={() => toggleDetail("funnel")}
              />
            </View>

            <View style={{ gap: spacing[3] }}>
              {discoveryFunnel.map((step) => (
                <View
                  key={step.label}
                  accessible
                  accessibilityLabel={`${step.label}: ${formatCount(step.value)}`}
                  style={{ gap: spacing[1] }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <AppText variant="micro" tone="muted">
                      {step.label}
                    </AppText>
                    <AppText variant="micro" style={{ fontWeight: "700" }}>
                      {formatCount(step.value)}
                    </AppText>
                  </View>
                  <View
                    style={{
                      height: 10,
                      borderRadius: radii.pill,
                      backgroundColor: palette.bgSoft,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        width: `${Math.round(step.ratio * 100)}%`,
                        height: "100%",
                        backgroundColor: step.color,
                      }}
                    />
                  </View>
                </View>
              ))}
            </View>
            {expanded === "funnel"
              ? detailText(
                  analytics.profileVisits > 0
                    ? `Each bar is its own count, compared with the biggest one. ${
                        formatShare(analytics.menuViews, analytics.profileVisits)
                          ? `Menu views were ${formatShare(analytics.menuViews, analytics.profileVisits)} of profile visits; `
                          : ""
                      }${formatCount(analytics.directionTaps)} ${analytics.directionTaps === 1 ? "tap" : "taps"} for directions.`
                    : "No profile visits in this range yet.",
                )
              : null}
          </View>

          {/* Top Dishes */}
          <View style={cardStyle}>
            <View style={cardHeaderStyle}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AppSymbol name="flame" fallback={Flame} size={20} color={palette.orange} />
                <AppText variant="bodyBold" accessibilityRole="header">
                  Top performing dishes
                </AppText>
              </View>
            </View>
            <View style={{ gap: spacing[3] }}>
              {analytics.topDishes.length === 0 ? (
                <AppText variant="bodySmall" tone="muted">
                  No dish-level view data yet.
                </AppText>
              ) : null}
              {analytics.topDishes.map((dish, idx) => (
                <View
                  key={dish.dishId}
                  style={{ flexDirection: "row", alignItems: "center", gap: spacing[3] }}
                >
                  <AppText variant="bodyBold" style={{ width: 20, color: palette.textMuted }}>
                    {idx + 1}
                  </AppText>
                  <View style={{ flex: 1 }}>
                    <AppText variant="bodyBold">{dish.name}</AppText>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <AppText variant="bodySmallBold">{formatCount(dish.views)} views</AppText>
                    <AppText variant="micro" tone="muted">
                      {formatCount(dish.saves)} saves
                    </AppText>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Customer Taste Tags */}
          <View style={cardStyle}>
            <View style={cardHeaderStyle}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AppSymbol
                  name="star.fill"
                  fallback={Star}
                  filled
                  size={20}
                  color={palette.amber}
                />
                <AppText variant="bodyBold" accessibilityRole="header">
                  Customer taste profile
                </AppText>
              </View>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
              {analytics.customerTasteTags.length === 0 ? (
                <AppText variant="bodySmall" tone="muted">
                  No customer taste-tag data yet.
                </AppText>
              ) : null}
              {analytics.customerTasteTags.map((tagObj) => (
                <View
                  key={tagObj.tag}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    backgroundColor: palette.bgSoft,
                    paddingHorizontal: spacing[3],
                    paddingVertical: spacing[2],
                    borderRadius: radii.pill,
                    gap: spacing[2],
                  }}
                >
                  <AppText variant="bodySmallBold">{tagObj.tag}</AppText>
                  <View
                    style={{
                      backgroundColor: palette.surface,
                      paddingHorizontal: 6,
                      paddingVertical: 2,
                      borderRadius: radii.pill,
                    }}
                  >
                    <AppText variant="micro" tone="muted">
                      {tagObj.count}
                    </AppText>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Peak Discovery Hours */}
          <View style={cardStyle}>
            <View style={cardHeaderStyle}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AppSymbol name="clock" fallback={Clock} size={20} color={palette.info} />
                <AppText variant="bodyBold" accessibilityRole="header">
                  Peak discovery hours
                </AppText>
              </View>
              <SeeMoreButton
                expanded={expanded === "hours"}
                label="Peak discovery hours"
                onPress={() => toggleDetail("hours")}
              />
            </View>
            <AppText variant="bodySmall" tone="muted" style={{ marginBottom: spacing[4] }}>
              When customers are viewing your stall (Singapore time)
            </AppText>
            <PeakHoursChart peakHours={analytics.peakDiscoveryHours} />
            {expanded === "hours"
              ? detailText(
                  "Busiest hours first. Each hour counts stall, menu and dish views that started in it.",
                )
              : null}
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

function MetricCard({
  label,
  value,
  trend,
  trendInStars = false,
  icon,
}: {
  label: string;
  value: string;
  trend: string;
  /** The trend is a change in stars: the star symbol follows the number. */
  trendInStars?: boolean;
  icon: React.ReactNode;
}) {
  const { componentRadii, palette, spacing, shadows } = useHungryTheme();
  const up = trend.startsWith("+");
  const down = trend.startsWith("-");
  const trendColor = up ? palette.success : down ? palette.error : palette.textMuted;
  return (
    <View
      style={[
        styles.metricCard,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: componentRadii.card,
          padding: spacing[4],
          ...shadows.card,
        },
      ]}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <View
          style={{
            backgroundColor: palette.bgSoft,
            padding: 6,
            borderRadius: componentRadii.iconButton,
          }}
        >
          {icon}
        </View>
        <View style={{ alignItems: "flex-end", gap: spacing[1] }}>
          <View
            accessible
            accessibilityLabel={describeTrend(trend, trendInStars)}
            style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
          >
            {up || down ? (
              <AppSymbol
                name={up ? "arrowtriangle.up.fill" : "arrowtriangle.down.fill"}
                fallback={up ? ArrowUpRight : ArrowDownRight}
                size={10}
                color={trendColor}
              />
            ) : null}
            <AppText variant="micro" style={{ color: trendColor, fontWeight: "700" }}>
              {trend}
            </AppText>
            {trendInStars && /^[+-]?\d/.test(trend) ? (
              <AppSymbol name="star.fill" fallback={Star} filled size={10} color={trendColor} />
            ) : null}
          </View>
        </View>
      </View>
      <View style={{ marginTop: spacing[3] }}>
        <AppText variant="h2" style={{ fontWeight: "900" }}>
          {value}
        </AppText>
        <AppText variant="micro" tone="muted" style={{ marginTop: 2, fontWeight: "700" }}>
          {label}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  metricCard: {
    width: "47.5%",
    borderWidth: 1,
  },
  chartCard: {
    borderWidth: 1,
  },
});
