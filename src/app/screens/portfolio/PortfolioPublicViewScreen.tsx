import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { NoDishPhoto } from "@/components/dish/NoDishPhoto";
import { ReportListSheet } from "@/components/portfolio";
import { AccessibleImage, AppText, Button, Card, Skeleton } from "@/components/ui";
import { Flag } from "@/components/ui/appSymbolIcons";
import { webShareUrl } from "@/constants/links";
import { runListMutation } from "@/features/checklistPortfolio/runListMutation";
import { buildMapsSearchUrl } from "@/features/detail/stallLocation";
import { shareLink } from "@/features/share/messagingShare";
import { openTrustedMapsUrl } from "@/lib/security/safeLinking";
import { useProfileStore } from "@/store/useProfileStore";
import { getHungryService } from "@/lib/services/serviceProvider";
import { usePortfolioStore } from "@/store/usePortfolioStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import type { PublicPortfolio } from "@/types/domain";
import { reportError } from "@/lib/monitoring/reportError";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<RootStackParamList, "PortfolioPublicView">;

export function PortfolioPublicViewScreen({ navigation, route }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const portfolioId = route.params.portfolioId;
  const follows = usePortfolioStore((state) => state.follows);
  const followPortfolio = usePortfolioStore((state) => state.followPortfolio);
  const unfollowPortfolio = usePortfolioStore((state) => state.unfollowPortfolio);
  const checkFollowStatus = usePortfolioStore((state) => state.checkFollowStatus);
  const refreshPortfolio = usePortfolioStore((state) => state.refreshPortfolio);
  const flagPortfolio = usePortfolioStore((state) => state.flagPortfolio);
  const storeOwnerId = usePortfolioStore(
    (state) => state.portfolios.find((entry) => entry.id === portfolioId)?.ownerId,
  );
  const profileId = useProfileStore((state) => state.profile.id);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const setReturnRoute = useSessionStore((state) => state.setReturnRoute);
  // Shared links usually come from someone else, often before the friend has
  // signed in, so read through the public RPC instead of the owner's tables.
  const [portfolio, setPortfolio] = useState<PublicPortfolio | null>(null);
  // A network error is not "private now": only a confirmed miss says so, and errors can retry.
  const [loadState, setLoadState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const isFollowing = follows[portfolioId] === true;
  const ownerId = portfolio?.ownerId ?? storeOwnerId;
  const isOwner = Boolean(ownerId) && ownerId === profileId;
  const followAfterSignIn = route.params.follow === true;

  useEffect(() => {
    let mounted = true;
    // A link to another list can reuse this page: the last list must not stay on screen.
    setPortfolio(null);
    setLoadState("loading");
    void getHungryService()
      .portfolio.getPublicPortfolio(portfolioId)
      .then((next) => {
        if (!mounted) return;
        setPortfolio(next);
        setLoadState(next ? "ready" : "missing");
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "PortfolioPublicView", action: "load" });
        if (mounted) setLoadState("error");
      });
    return () => {
      mounted = false;
    };
  }, [portfolioId, reloadKey]);

  // Signed in: know whether the list is already saved (a fresh install has no follows
  // loaded yet) and whose list it is, so the owner is not offered "Save this list".
  useEffect(() => {
    if (!isAuthenticated) return;
    void checkFollowStatus(portfolioId).catch(() => undefined);
    void refreshPortfolio(portfolioId).catch(() => undefined);
  }, [checkFollowStatus, isAuthenticated, portfolioId, refreshPortfolio]);

  const saveList = useCallback(
    () =>
      runListMutation(() => followPortfolio(portfolioId), {
        success: "Saved to your lists",
        failure: "Couldn't save the list.",
      }),
    [followPortfolio, portfolioId],
  );

  // Back from sign-in after tapping Save: finish the save instead of asking for another tap.
  useEffect(() => {
    if (!followAfterSignIn || !isAuthenticated || loadState !== "ready" || isOwner) return;
    navigation.setParams({ follow: undefined });
    if (!isFollowing) void saveList();
  }, [followAfterSignIn, isAuthenticated, isFollowing, isOwner, loadState, navigation, saveList]);

  const handleFollow = () => {
    // Sign-in is asked only when the friend wants to keep the list.
    if (!isAuthenticated) {
      setReturnRoute({ name: "PortfolioPublicView", params: { portfolioId, follow: true } });
      navigation.navigate("AuthStack", { screen: "Login" });
      return;
    }
    if (isFollowing) {
      void runListMutation(() => unfollowPortfolio(portfolioId), {
        success: "Removed from your lists",
        failure: "Couldn't remove the list.",
      });
      return;
    }
    void saveList();
  };

  const handleReport = () => {
    // Reports are tied to an account, so a guest signs in first and comes back to this list.
    if (!isAuthenticated) {
      setReturnRoute({ name: "PortfolioPublicView", params: { portfolioId } });
      navigation.navigate("AuthStack", { screen: "Login" });
      return;
    }
    setReportOpen(true);
  };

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
        <View style={{ flex: 1 }}>
          <AppText variant="h1">Hungry list</AppText>
          <AppText variant="bodySmall" tone="secondary">
            Shared with you
          </AppText>
        </View>
      </View>

      {!portfolio ? (
        loadState === "loading" ? (
          <View style={{ gap: spacing[3] }}>
            <Skeleton width="100%" height={120} borderRadius={radii.lg} />
            <Skeleton width="100%" height={84} borderRadius={radii.lg} />
            <Skeleton width="100%" height={84} borderRadius={radii.lg} />
          </View>
        ) : (
          <Card>
            <AppText variant="h3">
              {loadState === "error" ? "Couldn't load this list" : "List not found"}
            </AppText>
            {loadState === "missing" ? (
              <AppText variant="bodySmall" tone="secondary">
                It may be private now or no longer on Hungry.
              </AppText>
            ) : null}
            {loadState === "error" ? (
              <>
                <AppText variant="bodySmall" tone="secondary">
                  Check your connection and try again.
                </AppText>
                <Button
                  label="Retry"
                  variant="secondary"
                  onPress={() => setReloadKey((key) => key + 1)}
                />
              </>
            ) : null}
          </Card>
        )
      ) : (
        <>
          <Card>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: spacing[2],
              }}
            >
              <AppText variant="h2" style={{ flex: 1 }}>
                {portfolio.name}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Share ${portfolio.name}`}
                onPress={() =>
                  void shareLink(
                    {
                      kind: "portfolio",
                      id: portfolio.id,
                      message: `Check out ${portfolio.name} on Hungry`,
                      url: webShareUrl("portfolio", portfolio.id),
                    },
                    "system_share",
                  )
                }
                style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
              >
                <AppSymbol name="share" size={20} color={palette.accentText} />
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
              <AppText variant="bodySmall" tone="secondary">
                {`${portfolio.items.length} pick${portfolio.items.length === 1 ? "" : "s"}`}
                {portfolio.ownerDisplayName && !portfolio.ownerId
                  ? ` · by ${portfolio.ownerDisplayName}`
                  : ""}
              </AppText>
              {portfolio.ownerDisplayName && portfolio.ownerId ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${portfolio.ownerDisplayName}'s Food Portfolio`}
                  onPress={() =>
                    navigation.navigate("UserProfile", {
                      authorId: portfolio.ownerId,
                      authorName: portfolio.ownerDisplayName,
                    })
                  }
                  style={{ justifyContent: "center", minHeight: 44, paddingHorizontal: spacing[1] }}
                >
                  <AppText variant="bodySmallBold" tone="accent">
                    {` · by ${portfolio.ownerDisplayName}`}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
            {portfolio.description ? (
              <AppText variant="body" tone="secondary">
                {portfolio.description}
              </AppText>
            ) : null}
            {isOwner ? (
              <AppText variant="bodySmallBold" tone="secondary">
                Your list
              </AppText>
            ) : (
              <>
                <Button
                  label={isFollowing ? "Saved" : "Save this list"}
                  variant={isFollowing ? "secondary" : "primary"}
                  onPress={handleFollow}
                />
                <Button
                  label="Report"
                  size="sm"
                  fullWidth={false}
                  variant="ghost"
                  accessibilityLabel="Report this list"
                  leftIcon={
                    <AppSymbol name="flag" fallback={Flag} size={16} color={palette.text} />
                  }
                  onPress={handleReport}
                />
              </>
            )}
          </Card>

          {portfolio.items.map((item, index) => (
            <Pressable
              key={`${item.dishId ?? item.stallId}-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.name}`}
              // The nested "Get directions" link is swallowed by this row for screen readers,
              // so it is offered as an action on the row too.
              accessibilityActions={
                item.mapQuery ? [{ name: "directions", label: "Get directions" }] : undefined
              }
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === "directions" && item.mapQuery) {
                  void openTrustedMapsUrl(buildMapsSearchUrl(item.mapQuery));
                }
              }}
              onPress={() => {
                if (item.dishId)
                  navigation.navigate("DishDetail", {
                    dishId: item.dishId,
                    source: "collection_view",
                  });
                else if (item.stallId)
                  navigation.navigate("StallDetail", { venueId: item.stallId });
              }}
            >
              <Card style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
                {item.imageUrl ? (
                  <AccessibleImage
                    source={{ uri: item.imageUrl }}
                    style={{ borderRadius: radii.sm, height: 64, width: 64 }}
                    contentFit="cover"
                    decorative
                  />
                ) : (
                  <NoDishPhoto
                    dishName={item.name}
                    style={{ borderRadius: radii.sm, height: 64, width: 64 }}
                    iconSize={22}
                  />
                )}
                <View style={{ flex: 1, gap: 2 }}>
                  {/* The score sits beside the name, so a long dish name never cuts it off. */}
                  <View style={{ flexDirection: "row", gap: spacing[2] }}>
                    <AppText variant="bodyBold" numberOfLines={2} style={{ flex: 1 }}>
                      {portfolio.type === "ranking" ? `#${index + 1} ` : ""}
                      {item.name}
                    </AppText>
                    {item.score !== undefined ? (
                      <AppText variant="bodyBold">{`${item.score}/10`}</AppText>
                    ) : null}
                  </View>
                  {item.itemType === "dish" ? (
                    <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                      {[
                        item.stallName,
                        // An unknown price comes back as 0: left out, never "S$0.00".
                        item.price ? `S$${item.price.toFixed(2)}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </AppText>
                  ) : null}
                  {item.publicNotes ? (
                    <AppText variant="bodySmall" tone="secondary">
                      {item.publicNotes}
                    </AppText>
                  ) : null}
                  {item.mapQuery ? (
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={`Get directions to ${item.name}`}
                      hitSlop={8}
                      onPress={() => void openTrustedMapsUrl(buildMapsSearchUrl(item.mapQuery!))}
                    >
                      <AppText variant="bodySmallBold" tone="accent">
                        Get directions
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>
              </Card>
            </Pressable>
          ))}
        </>
      )}

      <ReportListSheet
        visible={reportOpen}
        isSending={isReporting}
        onClose={() => setReportOpen(false)}
        onSubmit={(reason, reportDetails) => {
          setIsReporting(true);
          void runListMutation(() => flagPortfolio(portfolioId, reason, reportDetails), {
            success: "Thanks. We'll review this list.",
            failure: "Couldn't send the report.",
          })
            .then((sent) => {
              if (sent) setReportOpen(false);
            })
            .finally(() => setIsReporting(false));
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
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
});
