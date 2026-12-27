import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Plus, Search } from "@/components/ui/appSymbolIcons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { ProfileStackParamList } from "@/app/navigation/navigationTypes";
import { PortfolioCard } from "@/components/portfolio";
import { AppText, Button, Card, Input, Skeleton, UnderlineTabs } from "@/components/ui";
import { useShallow } from "zustand/react/shallow";

import { resolveListItemCount } from "@/features/checklistPortfolio/listLabels";
import { useListCovers } from "@/features/saved/useListCovers";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { usePortfolioStore, type PortfolioListScope } from "@/store/usePortfolioStore";
import { useHungryTheme } from "@/theme";
import type { Portfolio } from "@/types/domain";
import { reportError } from "@/lib/monitoring/reportError";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<ProfileStackParamList, "PortfoliosHome">;
type PortfolioTab = PortfolioListScope;

/** What screen readers say, where the short label on screen leaves something out. */
const TAB_SPOKEN_LABELS: Partial<Record<PortfolioTab, string>> = { shared: "Shared with me" };

const TAB_LABELS: Record<PortfolioTab, string> = {
  mine: "My",
  shared: "Shared",
  following: "Following",
  discover: "Discover",
};

export function PortfoliosHomeScreen({ navigation }: Props) {
  const { palette, spacing } = useHungryTheme();
  const [activeTab, setActiveTab] = useState<PortfolioTab>("mine");
  const { portfolios, items, scopeIds, loadPortfolioScope, loadFollowedPortfolios } =
    usePortfolioStore(
      useShallow((state) => ({
        portfolios: state.portfolios,
        items: state.items,
        scopeIds: state.scopeIds,
        loadPortfolioScope: state.loadPortfolioScope,
        loadFollowedPortfolios: state.loadFollowedPortfolios,
      })),
    );
  // Each tab runs its own server query, so a busy Discover feed can't push your lists out.
  const tabIds = scopeIds[activeTab];
  const isLoaded = tabIds !== undefined;
  const [query, setQuery] = useState("");
  const insets = useSafeAreaInsets();
  // A failed load with no cache shows an error with Retry instead of "Loading..." forever.
  // Kept per tab, so a late failure never shows on the tab you moved to.
  const [failedTabs, setFailedTabs] = useState<Partial<Record<PortfolioTab, boolean>>>({});
  const loadFailed = failedTabs[activeTab] === true;
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async () => {
    setFailedTabs((current) => ({ ...current, [activeTab]: false }));
    // Follows load on their own: a failure there must not hide the lists.
    void loadFollowedPortfolios().catch((error) => {
      console.error("Failed to load followed lists:", error);
      reportError(error, { screen: "PortfoliosHomeScreen", action: "load_followed_lists" });
    });
    try {
      await loadPortfolioScope(activeTab);
    } catch (error) {
      console.error("Failed to load lists:", error);
      reportError(error, { screen: "PortfoliosHomeScreen", action: "load_lists", tab: activeTab });
      trackAnalyticsEvent("list_load_failed", { list_kind: "portfolio" });
      setFailedTabs((current) => ({ ...current, [activeTab]: true }));
    }
  }, [activeTab, loadFollowedPortfolios, loadPortfolioScope]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  }, [load]);

  useEffect(() => {
    void load();
  }, [load]);

  const visiblePortfolios = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const byId = new Map(portfolios.map((portfolio) => [portfolio.id, portfolio]));
    return (tabIds ?? [])
      .map((id) => byId.get(id))
      .filter((portfolio): portfolio is Portfolio => Boolean(portfolio))
      .filter((portfolio) => {
        if (!normalizedQuery) return true;
        return `${portfolio.name} ${portfolio.description ?? ""} ${portfolio.type}`
          .toLowerCase()
          .includes(normalizedQuery);
      });
  }, [portfolios, query, tabIds]);

  const covers = useListCovers(
    useMemo(() => visiblePortfolios.map((portfolio) => portfolio.id), [visiblePortfolios]),
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={[
        styles.content,
        {
          gap: spacing[4],
          padding: spacing[4],
          paddingTop: Math.max(insets.top, spacing[4]),
          paddingBottom: Math.max(insets.bottom + spacing[6], spacing[12]),
        },
      ]}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void refresh()} />}
    >
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => navigation.goBack()}
          style={styles.iconButton}
        >
          <AppSymbol name="back" size={22} weight="medium" color={palette.text} />
        </Pressable>
        <AppText variant="h1" style={{ flex: 1 }}>
          Your lists
        </AppText>
        {activeTab === "mine" ? (
          <Button
            label="Create list"
            fullWidth={false}
            size="sm"
            leftIcon={
              <AppSymbol name="plus" fallback={Plus} size={16} color={palette.textOnOrange} />
            }
            onPress={() => navigation.navigate("PortfolioCreate")}
          />
        ) : null}
      </View>

      {/* Each tab is as wide as its name and the row scrolls when they do not all fit (small phones,
          large text), so no name is cut off. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <UnderlineTabs
          accessibilityLabel="List sections"
          style={{ flexGrow: 1, justifyContent: "space-between" }}
          tabs={(Object.keys(TAB_LABELS) as PortfolioTab[]).map((tab) => ({
            value: tab,
            label: TAB_LABELS[tab],
            accessibilityLabel: `${TAB_SPOKEN_LABELS[tab] ?? TAB_LABELS[tab]} lists`,
          }))}
          value={activeTab}
          onChange={setActiveTab}
        />
      </ScrollView>

      <Input
        accessibilityLabel="Search your lists"
        placeholder="Search lists"
        value={query}
        onChangeText={setQuery}
        leftIcon={
          <AppSymbol name="magnifyingglass" fallback={Search} size={18} color={palette.textMuted} />
        }
      />

      {activeTab === "mine" ? (
        <Button
          label="Search public lists"
          fullWidth={false}
          variant="ghost"
          size="sm"
          style={{ alignSelf: "flex-start" }}
          onPress={() => navigation.navigate("PortfolioSearch")}
        />
      ) : null}

      {!isLoaded && loadFailed ? (
        <Card>
          <AppText variant="h3">{"Couldn't load lists"}</AppText>
          <AppText variant="body" tone="secondary">
            Check your connection and try again.
          </AppText>
          <Button label="Retry" variant="secondary" onPress={() => void load()} />
        </Card>
      ) : !isLoaded ? (
        <View style={{ gap: spacing[3] }}>
          <Skeleton width="100%" height={84} />
          <Skeleton width="100%" height={84} />
          <Skeleton width="100%" height={84} />
        </View>
      ) : visiblePortfolios.length === 0 ? (
        <Card>
          <AppText variant="h3">No lists here yet</AppText>
          <AppText variant="body" tone="secondary">
            {activeTab === "mine"
              ? "Create a list when you want to organise places worth recommending."
              : activeTab === "shared"
                ? "Lists a friend adds you to as a collaborator show up here."
                : "Try another tab or search term."}
          </AppText>
        </Card>
      ) : (
        visiblePortfolios.map((portfolio) => (
          <PortfolioCard
            key={portfolio.id}
            portfolio={portfolio}
            itemCount={resolveListItemCount(portfolio, items[portfolio.id])}
            coverPhotos={covers.get(portfolio.id) ?? []}
            onPress={() => navigation.navigate("PortfolioDetail", { portfolioId: portfolio.id })}
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  actionRow: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  content: {
    paddingBottom: 48,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
  },
  iconButton: {
    alignItems: "center",
    minHeight: 44,
    minWidth: 44,
    justifyContent: "center",
  },
  tab: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
});
