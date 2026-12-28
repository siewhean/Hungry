import { useCallback, useMemo, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Heart, MessageCircleMore, Share2, Store, UserPlus } from "@/components/ui/appSymbolIcons";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  AccessibleImage,
  AppHeader,
  AppText,
  Avatar,
  Button,
  EmptyState,
  Skeleton,
} from "@/components/ui";
import {
  groupActivityUpdates,
  isActivityUpdateForViewer,
  selectActivitySourceUpdates,
  type ActivityUpdate,
} from "@/features/home/activity";
import { formatTimeAgo } from "@/lib/date/formatTimeAgo";
import { listSharedStallPostsSync } from "@/features/social/sharedStallPosts";
import { getDataRepository, getServiceProvider } from "@/lib/services/serviceProvider";
import type { StallPost } from "@/types/domain";
import { useActivityStore } from "@/store/useActivityStore";
import { usePublishedPostStore } from "@/store/usePublishedPostStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { FeedEmptyIllustration } from "@/components/icons/food/SocialIllustrations";

import { useSessionStore } from "@/store/useSessionStore";

import { useWeeklyRecapStore } from "@/store/useWeeklyRecapStore";
type Props = NativeStackScreenProps<RootStackParamList, "ActivityInbox">;

export function ActivityInboxScreen({ navigation }: Props) {
  const readActivityIds = useActivityStore((state) => state.readActivityIds);
  const activityUpdates = useActivityStore((state) => state.activityUpdates);
  const dbActivityEvents = useActivityStore((state) => state.dbActivityEvents);
  const fetchActivityEvents = useActivityStore((state) => state.fetchActivityEvents);
  const userId = useProfileStore((state) => state.profile.id);
  const repository = getDataRepository();
  const publishedPosts = usePublishedPostStore((state) => state.posts);
  const posts = useMemo(() => {
    void publishedPosts;
    return listSharedStallPostsSync(repository);
  }, [publishedPosts, repository]);
  const postById = useMemo(() => new Map(posts.map((post) => [post.id, post])), [posts]);
  const { palette, spacing, semanticSpacing, radii } = useHungryTheme();
  const allUpdates = useMemo(() => {
    const sourceUpdates = selectActivitySourceUpdates(
      getServiceProvider().mode,
      dbActivityEvents,
      activityUpdates,
    );
    return sourceUpdates.map((update) => {
      if (update.target) return update;
      if (update.kind === "follow") return { ...update, target: "View profile" };
      // Label the post by its dish and stall, never by its raw id.
      const post = postById.get(update.postId);
      const dishName = post?.dishIds
        .map((dishId) => repository.getDishById(dishId)?.name)
        .find(Boolean);
      const venueName = post?.authorLocation?.trim();
      const label = [dishName, venueName].filter(Boolean).join(" · ");
      return { ...update, target: label || (update.postId ? "Your post" : "") };
    });
  }, [postById, activityUpdates, dbActivityEvents, repository]);

  const visibleUpdates = useMemo(() => {
    const parseRelativeMinutes = (value: string) => {
      const normalized = value.trim().toLowerCase();

      if (normalized === "now") return 0;

      const minutesMatch = normalized.match(/^(\d+)\s*m$/);
      if (minutesMatch) return Number(minutesMatch[1]);

      const hoursMatch = normalized.match(/^(\d+)\s*h$/);
      if (hoursMatch) return Number(hoursMatch[1]) * 60;

      const daysMatch = normalized.match(/^(\d+)\s*d$/);
      if (daysMatch) return Number(daysMatch[1]) * 60 * 24;

      return Number.POSITIVE_INFINITY;
    };

    const createdAt = (value: string, fallbackToRelative = true) => {
      const absolute = Date.parse(value);
      if (Number.isFinite(absolute)) {
        return absolute;
      }

      if (!fallbackToRelative) return Number.POSITIVE_INFINITY;

      return Date.now() - parseRelativeMinutes(value) * 60_000;
    };

    return allUpdates
      .filter((update) => isActivityUpdateForViewer(update, userId))
      .sort((a, b) => createdAt(b.time) - createdAt(a.time));
  }, [allUpdates, userId]);

  const styles = useMemo(
    () => createStyles({ spacing, semanticSpacing, radii }),
    [spacing, semanticSpacing, radii],
  );

  // Focus also covers the first mount: no separate mount effect (it double-fetched).
  useFocusEffect(
    useCallback(() => {
      void fetchActivityEvents();
      return undefined;
    }, [fetchActivityEvents]),
  );

  const markAllActivityRead = useActivityStore((state) => state.markAllActivityRead);
  const updatesHaveUnread = useMemo(
    () => groupActivityUpdates(visibleUpdates, readActivityIds).some((row) => row.isUnread),
    [readActivityIds, visibleUpdates],
  );

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bg }]} edges={["top"]}>
      <View style={styles.container}>
        <AppHeader
          title="Activity"
          // An action on the current view lives in the header (HIG, Toolbars), not in the list.
          right={
            updatesHaveUnread ? (
              <Button
                label="Read all"
                variant="ghost"
                size="sm"
                fullWidth={false}
                accessibilityLabel="Mark all updates as read"
                onPress={() => void markAllActivityRead()}
                testID="activity-mark-all-read"
              />
            ) : undefined
          }
          horizontalPadding={semanticSpacing.screenEdge}
        />

        <UpdatesTab
          navigation={navigation}
          updates={visibleUpdates}
          postById={postById}
          onRefresh={fetchActivityEvents}
        />
      </View>
    </SafeAreaView>
  );
}

const CORRECTION_KIND_LABELS: Record<string, string> = {
  closed: "Stall is closed",
  wrong_price: "Price is wrong",
  wrong_hours: "Opening hours are wrong",
  wrong_unit: "Stall unit is wrong",
  wrong_address: "Address should be a named location",
  wrong_dish_info: "Dish details are wrong",
  duplicate: "Duplicate listing",
  sold_out: "Sold out today",
  other: "Other issue",
};

function UpdatesTab({
  navigation,
  updates,
  postById,
  onRefresh,
}: {
  navigation: Props["navigation"];
  updates: ActivityUpdate[];
  postById: Map<string, StallPost>;
  onRefresh: () => Promise<void>;
}) {
  const { palette, spacing, semanticSpacing, radii } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const [selectedUpdate, setSelectedUpdate] = useState<ActivityUpdate | null>(null);
  const readActivityIds = useActivityStore((state) => state.readActivityIds);
  const markActivityRead = useActivityStore((state) => state.markActivityRead);
  const fetchMoreActivityEvents = useActivityStore((state) => state.fetchMoreActivityEvents);
  const hasLoadedActivity = useActivityStore((state) => state.hasLoadedActivity);
  const activityLoadFailed = useActivityStore((state) => state.activityLoadFailed);
  const hasMoreActivity = useActivityStore((state) => state.hasMoreActivity);
  const isLoadingMoreActivity = useActivityStore((state) => state.isLoadingMoreActivity);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  }, [onRefresh]);
  const rows = useMemo(
    () => groupActivityUpdates(updates, readActivityIds),
    [readActivityIds, updates],
  );
  // Mock mode has no server read to wait for.
  const isFirstLoad = !hasLoadedActivity && getServiceProvider().mode !== "mock";

  const recapOwner = useSessionStore((state) => state.authenticatedUserId);
  const recapWeek = useWeeklyRecapStore((state) =>
    recapOwner ? state.archived[recapOwner] : undefined,
  );

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => void handleRefresh()}
          tintColor={palette.orange}
        />
      }
      contentContainerStyle={{
        gap: spacing[4],
        paddingHorizontal: semanticSpacing.screenEdge,
        paddingTop: semanticSpacing.screenEdge,
        paddingBottom: spacing[12],
      }}
    >
      {recapWeek !== undefined ? (
        <Button
          label="Your week in food"
          variant="secondary"
          onPress={() => navigation.navigate("WeeklyRecap", { week: recapWeek })}
        />
      ) : null}
      {activityLoadFailed && rows.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Couldn't refresh updates. Showing the last ones we loaded. Tap to try again"
          onPress={() => void handleRefresh()}
          style={{
            backgroundColor: palette.bgSoft,
            borderColor: palette.border,
            borderRadius: radii.md,
            borderWidth: 1,
            padding: spacing[3],
          }}
        >
          <AppText variant="bodySmall" tone="secondary">
            Couldn&apos;t refresh. Showing the last updates we loaded. Tap to try again.
          </AppText>
        </Pressable>
      ) : null}

      {rows.map((update) => {
        const post = update.postId ? postById.get(update.postId) : undefined;
        const kindColor = update.kind === "like" ? palette.errorText : palette.orangeText;
        const isUnread = update.isUnread;
        const isSystemUpdate =
          update.kind === "catalog_correction" ||
          update.kind === "board" ||
          update.kind === "submission";
        const description =
          update.kind === "follow_request"
            ? `${update.actorName} requested to follow you. Open follow requests`
            : update.kind === "board"
              ? `${update.text}. Open the Leaderboard`
              : update.kind === "follow"
                ? `${update.actorName} started following you. Open their profile`
                : `${update.actorName} ${update.text}${update.target ? `: ${update.target}` : ""}. ${formatTimeAgo(update.time)}`;

        const kindIcon =
          update.kind === "like" ? (
            <AppSymbol
              name="heart"
              fallback={Heart}
              size={isSystemUpdate ? 20 : 11}
              color={kindColor}
            />
          ) : update.kind === "share" ? (
            <AppSymbol
              name="square.and.arrow.up"
              fallback={Share2}
              size={isSystemUpdate ? 20 : 11}
              color={kindColor}
            />
          ) : update.kind === "submission" ? (
            <AppSymbol
              name="storefront"
              fallback={Store}
              size={isSystemUpdate ? 20 : 11}
              color={kindColor}
            />
          ) : update.kind === "catalog_correction" ? (
            <AppSymbol name="done" size={isSystemUpdate ? 20 : 11} color={kindColor} />
          ) : update.kind === "board" || update.kind === "top_picks" ? (
            <AppSymbol name="leaderboard" size={isSystemUpdate ? 20 : 11} color={kindColor} />
          ) : update.kind === "follow_request" || update.kind === "follow" ? (
            <AppSymbol
              name="person.badge.plus"
              fallback={UserPlus}
              size={isSystemUpdate ? 20 : 11}
              color={kindColor}
            />
          ) : (
            <AppSymbol
              name="ellipsis.bubble"
              fallback={MessageCircleMore}
              size={isSystemUpdate ? 20 : 11}
              color={kindColor}
            />
          );

        return (
          <Pressable
            key={update.id}
            accessibilityRole="button"
            accessibilityLabel={isUnread ? `Unread. ${description}` : description}
            onPress={() => {
              update.memberIds.forEach((memberId) => markActivityRead("update", memberId));
              if (update.kind === "follow_request") {
                navigation.navigate("FollowRequests");
                return;
              }
              if (update.kind === "board") {
                navigation.navigate("Leaderboard");
                return;
              }
              if (update.kind === "top_picks" && update.actorId) {
                navigation.navigate("FoodRanking", {
                  userId: update.actorId,
                  userName: update.actorName,
                  foodType: update.foodType,
                });
                return;
              }
              if (update.kind === "follow") {
                navigation.navigate("UserProfile", {
                  authorName: update.actorName,
                  authorAvatarUrl: update.actorAvatarUrl,
                  authorId: update.actorId,
                });
                return;
              }
              // A stall submission keeps its own id in postId: it has no post page to open.
              if (update.postId && update.kind !== "submission") {
                navigation.navigate("ActivityPostDetail", {
                  postId: update.postId,
                  updateId: update.id,
                });
                return;
              }
              setSelectedUpdate(update);
            }}
            style={[stylesInline.updateRow, { gap: spacing[3] }]}
          >
            {isSystemUpdate ? (
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: palette.orangeLight,
                  borderRadius: radii.pill,
                  height: 40,
                  justifyContent: "center",
                  width: 40,
                }}
              >
                {kindIcon}
              </View>
            ) : (
              <View style={{ height: 40, position: "relative", width: 40 }}>
                <Avatar uri={update.actorAvatarUrl} name={update.actorName} size={40} />
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: palette.surface,
                    borderColor: palette.bg,
                    borderRadius: radii.pill,
                    borderWidth: 1.5,
                    bottom: -2,
                    height: 18,
                    justifyContent: "center",
                    position: "absolute",
                    right: -2,
                    width: 18,
                  }}
                >
                  {kindIcon}
                </View>
              </View>
            )}
            <View style={{ flex: 1, gap: spacing[0.5] }}>
              <View style={stylesInline.rowBetween}>
                <AppText variant="bodySmallBold" numberOfLines={1} style={{ flex: 1 }}>
                  {update.actorName}
                </AppText>
                <AppText variant="micro" tone="secondary">
                  {formatTimeAgo(update.time)}
                </AppText>
              </View>
              <AppText variant="bodySmall" tone="secondary" style={stylesInline.updateText}>
                {update.text}
              </AppText>
              {update.target ? (
                <AppText variant="micro" tone="muted" numberOfLines={1}>
                  {update.target}
                </AppText>
              ) : null}
            </View>
            <View style={stylesInline.updateMediaSlot}>
              {post ? (
                <AccessibleImage
                  source={{ uri: post.mediaUrl }}
                  style={{ width: 52, height: 52, borderRadius: radii.md }}
                  decorative
                />
              ) : null}
              {isUnread ? (
                <UnreadDot
                  accessibilityLabel="Unread update"
                  backgroundColor={palette.orangeControl}
                  borderColor={palette.bg}
                />
              ) : null}
              <AppSymbol name="chevronRight" size={16} color={palette.textMuted} />
            </View>
          </Pressable>
        );
      })}

      {hasMoreActivity && rows.length > 0 ? (
        <Button
          label="Show older updates"
          variant="ghost"
          size="sm"
          loading={isLoadingMoreActivity}
          onPress={() => void fetchMoreActivityEvents()}
        />
      ) : null}

      {rows.length === 0 && isFirstLoad ? (
        <View accessibilityLabel="Loading updates" style={{ gap: spacing[4] }}>
          {[0, 1, 2].map((index) => (
            <View key={index} style={[stylesInline.updateRow, { gap: spacing[3] }]}>
              <Skeleton width={40} height={40} borderRadius={radii.pill} />
              <View style={{ flex: 1, gap: spacing[1] }}>
                <Skeleton width="40%" height={14} />
                <Skeleton width="80%" height={12} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {rows.length === 0 && !isFirstLoad && activityLoadFailed ? (
        <EmptyState
          kind="error"
          title="Couldn't load updates"
          body="Check your connection and try again."
          ctaLabel="Try again"
          onPress={() => void handleRefresh()}
        />
      ) : null}

      {rows.length === 0 && recapWeek === undefined && !isFirstLoad && !activityLoadFailed ? (
        <EmptyState
          title="No updates yet"
          body="Activity updates will appear here."
          icon={<FeedEmptyIllustration testID="activity-empty-art" />}
        />
      ) : null}

      <Modal
        visible={selectedUpdate !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setSelectedUpdate(null)}
      >
        <View
          style={{
            backgroundColor: "rgba(0,0,0,0.45)",
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: spacing[4],
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
          }}
        >
          <View
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: radii.xl,
              borderWidth: StyleSheet.hairlineWidth,
              gap: spacing[4],
              padding: spacing[4],
            }}
          >
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
                gap: spacing[2],
              }}
            >
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: spacing[2], flex: 1 }}
              >
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: palette.orangeLight,
                    borderRadius: radii.pill,
                    height: 32,
                    justifyContent: "center",
                    width: 32,
                  }}
                >
                  <AppSymbol name="done" size={18} color={palette.orangeText} />
                </View>
                <AppText variant="h3" style={{ flex: 1 }} numberOfLines={2}>
                  {selectedUpdate?.correctionDetail?.venueName ??
                    selectedUpdate?.actorName ??
                    "Update"}
                </AppText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close update details"
                onPress={() => setSelectedUpdate(null)}
                style={{
                  alignItems: "center",
                  height: 36,
                  justifyContent: "center",
                  width: 36,
                }}
              >
                <AppSymbol name="close" size={20} color={palette.textSecondary} />
              </Pressable>
            </View>

            {selectedUpdate?.correctionDetail ? (
              <View style={{ gap: spacing[3] }}>
                <View
                  style={{
                    backgroundColor: palette.bgSoft,
                    borderRadius: radii.lg,
                    gap: spacing[1],
                    padding: spacing[3],
                  }}
                >
                  <AppText variant="micro" tone="muted" style={{ fontWeight: "700" }}>
                    WHAT CHANGED
                  </AppText>
                  <AppText variant="bodyBold">
                    {selectedUpdate.correctionDetail.changeSummary}
                  </AppText>
                  {selectedUpdate.correctionDetail.venueAddress ? (
                    <AppText variant="bodySmall" tone="secondary">
                      {selectedUpdate.correctionDetail.venueAddress}
                    </AppText>
                  ) : null}
                </View>

                <View
                  style={{
                    backgroundColor: palette.bgSoft,
                    borderRadius: radii.lg,
                    gap: spacing[1],
                    padding: spacing[3],
                  }}
                >
                  <AppText variant="micro" tone="muted" style={{ fontWeight: "700" }}>
                    WHAT YOU REPORTED
                  </AppText>
                  <AppText variant="bodySmallBold">
                    {CORRECTION_KIND_LABELS[selectedUpdate.correctionDetail.kind] ??
                      selectedUpdate.correctionDetail.kind}
                  </AppText>
                  {selectedUpdate.correctionDetail.note ? (
                    <AppText variant="bodySmall" tone="secondary">
                      {`"${selectedUpdate.correctionDetail.note}"`}
                    </AppText>
                  ) : null}
                </View>

                <View style={{ flexDirection: "row", gap: spacing[2] }}>
                  {selectedUpdate.correctionDetail.dishId ? (
                    <Button
                      label="View dish"
                      onPress={() => {
                        const dishId = selectedUpdate.correctionDetail!.dishId!;
                        setSelectedUpdate(null);
                        navigation.navigate("DishDetail", { dishId, source: "activity_post" });
                      }}
                    />
                  ) : selectedUpdate.correctionDetail.venueId ? (
                    <Button
                      label="View stall"
                      onPress={() => {
                        const venueId = selectedUpdate.correctionDetail!.venueId;
                        setSelectedUpdate(null);
                        navigation.navigate("StallDetail", { venueId });
                      }}
                    />
                  ) : null}
                </View>
              </View>
            ) : selectedUpdate ? (
              <View style={{ gap: spacing[2] }}>
                <AppText variant="body">{selectedUpdate.text}</AppText>
                {selectedUpdate.target ? (
                  <AppText variant="bodySmall" tone="secondary">
                    {selectedUpdate.target}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function UnreadDot({
  accessibilityLabel,
  backgroundColor,
  borderColor,
}: {
  accessibilityLabel: string;
  backgroundColor: string;
  borderColor: string;
}) {
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={[
        stylesInline.unreadDot,
        {
          backgroundColor,
          borderColor,
        },
      ]}
    />
  );
}

const stylesInline = StyleSheet.create({
  rowBetween: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  updateRow: {
    alignItems: "center",
    flexDirection: "row",
  },
  updateText: {
    alignSelf: "stretch",
    width: "100%",
  },
  updateMediaSlot: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "flex-end",
  },
  updateUnreadSlot: {
    alignItems: "center",
    height: 56,
    justifyContent: "center",
    width: 14,
  },
  unreadDot: {
    borderRadius: 999,
    borderWidth: 2,
    height: 14,
    width: 14,
  },
  kindBadge: {
    alignItems: "center",
    borderRadius: 999,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
});

const createStyles = ({
  spacing,
  semanticSpacing,
  radii,
}: Pick<ReturnType<typeof useHungryTheme>, "spacing" | "semanticSpacing" | "radii">) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
    },
    container: {
      flex: 1,
    },
  });
