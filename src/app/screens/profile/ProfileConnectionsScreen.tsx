import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RouteProp, useIsFocused, useRoute } from "@react-navigation/native";

import {
  AppSymbol,
  AppText,
  Avatar,
  Button,
  Chip,
  EmptyState,
  Input,
  ListRow,
  SegmentedControl,
} from "@/components/ui";
import { FollowingFeedList } from "@/components/social/FollowingFeedList";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { rankChipLabel, useWeeklyRanks } from "@/features/leaderboard/boardRanks";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { OverflowMenu } from "@/components/ui/OverflowMenu";
import { FollowPillButton } from "@/components/social/FollowPillButton";
import { PeopleSuggestionsSection } from "@/components/social/PeopleSuggestionsSection";
import {
  FollowersEmptyIllustration,
  FollowingEmptyIllustration,
  PeopleFoundIllustration,
} from "@/components/icons/food/SocialIllustrations";
import { getRootNavigation } from "@/app/navigation/getRootNavigation";
import { useFollowPress } from "@/features/profile/useFollowPress";
import { tasteMatchLabel } from "@/features/social/relationship";
import { useTasteMatches } from "@/features/social/useTasteMatches";
import { reportError } from "@/lib/monitoring/reportError";
import { getBlockedAuthorIdsForSession, useSafetyVersion } from "@/lib/security/communitySafety";
import { confirmAction } from "@/lib/runtime/confirmAction";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useRememberedState } from "@/features/profile/useRememberedState";
import {
  forgetCachedRead,
  peekCachedRead,
  readCacheKey,
  rememberCachedRead,
} from "@/store/useReadCacheStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { useProfileStore } from "@/store/useProfileStore";
import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import type { ProfileStackParamList } from "./ProfileStack";
import { ProfileScreenShell } from "./ProfileScreenShell";

// Also registered on the root stack (UserFollowers/UserFollowing) for other users' profiles,
// and as FollowingFeed (your own People, on the Feed tab).
type ProfileConnectionsRoute = RouteProp<
  ProfileStackParamList &
    Pick<RootStackParamList, "UserFollowers" | "UserFollowing" | "FollowingFeed">,
  "Followers" | "Following" | "UserFollowers" | "UserFollowing" | "FollowingFeed"
>;

/** People's tabs. Feed (dishes from people you follow) is on your own People only. */
export type PeopleTab = "followers" | "following" | "feed";
type PeopleSort = "match" | "newest";

/** "Followers 120" for a tab label; the bare word while the count is unknown. */
export function peopleTabLabel(word: string, count: number | null | undefined): string {
  return typeof count === "number" ? `${word} ${count}` : word;
}

/** A person's second line: taste match and their place on this week's board. */
export function personSubtitle(tasteMatch?: number, rank?: number | null): string | undefined {
  const parts = [
    tasteMatch !== undefined ? tasteMatchLabel(tasteMatch) : null,
    rankChipLabel(rank) ? `${rankChipLabel(rank)} this week` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

type UserProfileItem = {
  userId: string;
  name: string;
  avatarUrl: string;
};

type Props =
  | NativeStackScreenProps<ProfileStackParamList, "Followers" | "Following">
  | NativeStackScreenProps<RootStackParamList, "UserFollowers" | "UserFollowing" | "FollowingFeed">;

/** Rows per request; matches the list RPCs' default page size. */
const CONNECTIONS_PAGE_SIZE = 100;
/** The most rows the list RPCs return in one request. */
const MAX_CONNECTIONS_READ = 500;
/** People-search results shown under your Following list. */
const FIND_PEOPLE_LIMIT = 20;
const FIND_PEOPLE_DEBOUNCE_MS = 350;

type RememberedConnections = { people: UserProfileItem[]; rowCount: number };

function withoutBlocked(people: UserProfileItem[]): UserProfileItem[] {
  const blocked = getBlockedAuthorIdsForSession();
  return blocked.size > 0 ? people.filter((person) => !blocked.has(person.userId)) : people;
}

function rememberedConnections(key: string): RememberedConnections | undefined {
  const value = peekCachedRead<RememberedConnections>(key)?.value;
  if (!value || !Array.isArray(value.people)) return undefined;
  // Someone blocked since the list was remembered has left it.
  const people = withoutBlocked(value.people);
  return people.length > 0 ? { ...value, people } : undefined;
}

function toPersonItems(users: { userId: string; displayName: string; avatarUrl?: string }[]) {
  return users
    .filter((user) => Boolean(user.userId))
    .map((user) => ({
      userId: user.userId,
      name: user.displayName.trim() || "Hungry User",
      avatarUrl: user.avatarUrl ?? "",
    }));
}

function mergePeople(current: UserProfileItem[], next: UserProfileItem[]) {
  const seen = new Set(current.map((person) => person.userId));
  const merged = [...current];
  next.forEach((person) => {
    if (seen.has(person.userId)) return;
    seen.add(person.userId);
    merged.push(person);
  });
  return merged;
}

/**
 * One person, as a plain list row: avatar, name, and on the right a tinted Follow button (and, on
 * your own Followers list, a "..." menu with Remove). The row that opens their profile and the
 * buttons are siblings, not nested: an accessible parent groups its children on iOS, which would
 * hide the buttons from VoiceOver.
 */
const PersonRow = memo(function PersonRow({
  person,
  viewerId,
  canRemove,
  first,
  tasteMatch,
  rank,
  onOpen,
  onRemove,
}: {
  person: UserProfileItem;
  viewerId: string;
  /** 0-100 taste match with the viewer, when both have a palate. */
  tasteMatch?: number;
  /** Their place on this week's Most active board. */
  rank?: number | null;
  /** Your own Followers list: offer "Remove", and "Follow back" for people you do not follow. */
  canRemove: boolean;
  first: boolean;
  onOpen: (person: UserProfileItem) => void;
  onRemove: (person: UserProfileItem) => void;
}) {
  const { palette, spacing } = useHungryTheme();
  const followPress = useFollowPress();
  const isFollowing = useSocialStore((state) => Boolean(state.followedUserIds[person.userId]));
  const isRequested = useSocialStore(
    (state) =>
      !state.followedUserIds[person.userId] && Boolean(state.requestedUserIds[person.userId]),
  );
  const canShowFollowButton = person.userId !== viewerId;
  const label = isRequested
    ? "Requested"
    : isFollowing
      ? "Following"
      : canRemove
        ? "Follow back"
        : "Follow";

  const trailing =
    canShowFollowButton || canRemove ? (
      <View
        testID={`person-actions-${person.userId}`}
        style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}
      >
        {canShowFollowButton ? (
          <FollowPillButton
            label={label}
            accessibilityLabel={
              isRequested ? `Follow request sent to ${person.name}` : `${label} ${person.name}`
            }
            accessibilityHint={isRequested ? "Cancels your follow request" : undefined}
            muted={isFollowing || isRequested}
            tinted
            minWidth={0}
            onPress={() =>
              followPress({
                userId: person.userId,
                name: person.name,
                avatarUrl: person.avatarUrl,
              })
            }
          />
        ) : null}
        {canRemove && canShowFollowButton ? (
          <OverflowMenu
            accessibilityLabel={`More options for ${person.name}`}
            openAccessibilityLabel={`Close options for ${person.name}`}
            items={[
              {
                id: "remove-follower",
                title: "Remove follower",
                symbol: "close",
                destructive: true,
                onPress: () => onRemove(person),
              },
            ]}
            triggerStyle={{
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              width: 36,
            }}
          >
            <AppSymbol name="rowActions" size={20} weight="regular" color={palette.textSecondary} />
          </OverflowMenu>
        ) : null}
      </View>
    ) : null;

  return (
    <ListRow
      first={first}
      title={person.name}
      subtitle={personSubtitle(tasteMatch, rank)}
      titleLines={2}
      accessibilityHint={
        FEATURE_FLAGS.foodPortfolioEnabled ? "Opens their Food Portfolio" : "Opens their profile"
      }
      // Buttons fill the right side; a chevron there only squeezed the name.
      chevron={!trailing}
      onPress={() => onOpen(person)}
      leading={<Avatar name={person.name} uri={person.avatarUrl} size={44} />}
      trailing={trailing}
    />
  );
});

function ProfileConnectionsScreen({ navigation }: Props) {
  const { palette, spacing } = useHungryTheme();
  const screenRoute = useRoute<ProfileConnectionsRoute>();
  // FollowingFeed's params are a stall filter, not a person: it is always your own People.
  const route = {
    name: screenRoute.name,
    params:
      screenRoute.name === "FollowingFeed"
        ? undefined
        : (screenRoute.params as { userId?: string; userDisplayName?: string } | undefined),
  };
  const rootNavigation = getRootNavigation(navigation as any);
  const markFollowedUserIds = useSocialStore((state) => state.markFollowedUserIds);
  const [searchQuery, setSearchQuery] = useState("");
  const profile = useProfileStore((state) => state.profile);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const targetUserId = route.params?.userId ?? profile.id;
  const targetDisplayName = route.params?.userDisplayName?.trim() || profile.displayName;
  const isOwnProfile = targetUserId === profile.id;
  const showFeedTab = isOwnProfile && FEATURE_FLAGS.foodPortfolioEnabled;
  const initialTab: PeopleTab =
    route.name === "FollowingFeed"
      ? showFeedTab
        ? "feed"
        : "following"
      : route.name === "Following" || route.name === "UserFollowing"
        ? "following"
        : "followers";
  const [tab, setTab] = useState<PeopleTab>(initialTab);
  const isFollowingTab = tab === "following";
  const isFeedTab = tab === "feed";
  const feedVenue =
    route.name === "FollowingFeed"
      ? (screenRoute.params as RootStackParamList["FollowingFeed"])
      : undefined;
  const [venueFilter, setVenueFilter] = useState(feedVenue?.venueId ? feedVenue : undefined);
  const [sort, setSort] = useState<PeopleSort>("match");
  const [followCounts, setFollowCounts, rememberFollowCounts] = useRememberedState<{
    followersCount: number;
    followingCount: number;
  }>(isAuthenticated ? readCacheKey(profile.id, `follow-counts:${targetUserId}`) : null);
  const [requestCount, setRequestCount] = useState(0);
  // A block made on a profile or post opened from here takes the person off these lists at once.
  const safetyVersion = useSafetyVersion();
  const weeklyRanks = useWeeklyRanks(FEATURE_FLAGS.foodPortfolioEnabled && isAuthenticated);
  // Counts, requests and the list are read again when you come back, so an answered request or a
  // follow made on a profile opened from here shows.
  const isFocused = useIsFocused();

  useEffect(() => {
    trackAnalyticsEvent("people_opened", { tab: initialTab, own: isOwnProfile });
    // Once per screen.
  }, []);

  useEffect(() => {
    if (!isFocused) return;
    let isActive = true;
    void getHungryService()
      .social.getFollowCounts(targetUserId)
      .then((counts) => {
        if (!isActive) return;
        setFollowCounts(counts);
        if (counts) rememberFollowCounts(counts);
      })
      .catch((error) => {
        reportError(error, { screen: "ProfileConnections", action: "load_follow_counts" });
      });
    if (isOwnProfile && isAuthenticated) {
      void getHungryService()
        .social.getFollowRequestCount()
        .then((count) => {
          if (isActive) setRequestCount(count);
        })
        .catch((error) => {
          reportError(error, { screen: "ProfileConnections", action: "load_request_count" });
        });
    }
    return () => {
      isActive = false;
    };
  }, [
    isAuthenticated,
    isFocused,
    isOwnProfile,
    rememberFollowCounts,
    safetyVersion,
    setFollowCounts,
    targetUserId,
  ]);
  // Lists come only from the server for the profile being viewed; local follow state
  // only drives each row's Follow button.
  // The last list this account saw for the person and tab shows at once while the server answers.
  const connectionsKey = isAuthenticated
    ? readCacheKey(
        profile.id,
        `connections:${targetUserId}:${isFollowingTab ? "following" : "followers"}`,
      )
    : null;
  const firstRemembered = useMemo(
    () => (connectionsKey ? rememberedConnections(connectionsKey) : undefined),
    // Read once, when the screen opens; tab switches read their own key in the load effect.

    [],
  );
  const [people, setPeople] = useState<UserProfileItem[]>(firstRemembered?.people ?? []);
  const [isLoadingConnections, setIsLoadingConnections] = useState(!firstRemembered);
  // Server rows fetched so far (offset for the next page) and whether another page may exist.
  const [loadedRowCount, setLoadedRowCount] = useState(firstRemembered?.rowCount ?? 0);
  const [hasMore, setHasMore] = useState(
    firstRemembered ? firstRemembered.rowCount === CONNECTIONS_PAGE_SIZE : false,
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // A failed next page stops the paging until Retry; the people already loaded stay.
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  // Private account (viewer not an approved follower) or blocked pair: the lists are hidden.
  const [listsHidden, setListsHidden] = useState(false);
  // A failed read is shown as an error with Retry, never as an empty list.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const normalizedQuery = searchQuery.toLowerCase().trim();

  const loadPage = useCallback(
    (offset: number, limit: number = CONNECTIONS_PAGE_SIZE) => {
      const service = getHungryService().social;
      const page = { limit, offset };
      return (
        isFollowingTab
          ? service.listFollowing(targetUserId, page)
          : service.listFollowers(targetUserId, page)
      ).then((users) => {
        const nextPeople = toPersonItems(users);
        if (isFollowingTab && isOwnProfile) {
          markFollowedUserIds(nextPeople.map((person) => person.userId));
        }
        return { nextPeople, rowCount: users.length };
      });
    },
    [isFollowingTab, isOwnProfile, markFollowedUserIds, targetUserId],
  );

  useEffect(() => {
    // Rows may show "Requested" for requests approved or declined since they were sent.
    void useSocialStore
      .getState()
      .reconcileRequestedFollows()
      .catch(() => undefined);
  }, [targetUserId, isFollowingTab]);

  // Bumped whenever the list being shown changes, so a page loaded for an older list is dropped.
  const listGeneration = useRef(0);
  // The list on screen has been read, so coming back to it only refreshes it.
  const shownListRef = useRef<string | null>(null);
  const loadedRowCountRef = useRef(0);
  loadedRowCountRef.current = loadedRowCount;
  useEffect(() => {
    if (!isFocused) return;
    let isActive = true;
    listGeneration.current += 1;
    const service = getHungryService().social;
    const listId = `${profile.id}:${targetUserId}:${isFollowingTab}:${reloadKey}`;
    const isReturn = shownListRef.current === listId;
    // Coming back reads every row already loaded in one request, so the list does not get shorter.
    const limit = isReturn
      ? Math.min(Math.max(loadedRowCountRef.current, CONNECTIONS_PAGE_SIZE), MAX_CONNECTIONS_READ)
      : CONNECTIONS_PAGE_SIZE;
    // A remembered list stays on screen while the fresh one loads; without one, show the spinner.
    const remembered = connectionsKey ? rememberedConnections(connectionsKey) : undefined;
    // Remembered people are only shown: who you follow now comes from the server's answer.
    if (!isReturn) {
      setIsLoadingConnections(!remembered);
      setListsHidden(false);
      setLoadFailed(false);
      setLoadMoreFailed(false);
      setPeople(remembered?.people ?? []);
      setHasMore(remembered ? remembered.rowCount === CONNECTIONS_PAGE_SIZE : false);
      setLoadedRowCount(remembered?.rowCount ?? 0);
    }

    void Promise.all([
      loadPage(0, limit).catch((error: unknown) => {
        reportError(error, { screen: "ProfileConnections", action: "load_connections" });
        return null;
      }),
      isOwnProfile
        ? Promise.resolve(true)
        : service.canViewFollowLists(targetUserId).catch((error) => {
            // Fails closed: if we cannot tell, the lists stay hidden.
            reportError(error, { screen: "ProfileConnections", action: "can_view_follow_lists" });
            return null;
          }),
    ]).then(([page, canView]) => {
      if (!isActive) return;
      setIsLoadingConnections(false);
      if (!page && canView !== false) {
        // A failed refresh keeps the list on screen; the error state is only for an empty one.
        if (isReturn || remembered) return;
        setPeople([]);
        setLoadFailed(true);
        return;
      }
      shownListRef.current = listId;
      setListsHidden(!canView);
      setLoadFailed(false);
      setLoadMoreFailed(false);
      setPeople(canView && page ? mergePeople([], page.nextPeople) : []);
      setLoadedRowCount(page?.rowCount ?? 0);
      setHasMore(Boolean(canView) && page?.rowCount === limit);
      if (connectionsKey) {
        // An empty or hidden list is forgotten so a later visit never shows people who left it.
        if (canView && page && page.nextPeople.length > 0) {
          rememberCachedRead(connectionsKey, {
            people: page.nextPeople.slice(0, CONNECTIONS_PAGE_SIZE),
            rowCount: Math.min(page.rowCount, CONNECTIONS_PAGE_SIZE),
          });
        } else {
          forgetCachedRead(connectionsKey);
        }
      }
    });

    return () => {
      isActive = false;
    };
  }, [
    connectionsKey,
    isFocused,
    isFollowingTab,
    isOwnProfile,
    loadPage,
    profile.id,
    reloadKey,
    targetUserId,
  ]);

  const loadMore = useCallback(() => {
    if (isLoadingConnections || isLoadingMore || !hasMore || loadFailed) return;
    setIsLoadingMore(true);
    setLoadMoreFailed(false);
    const generation = listGeneration.current;
    void loadPage(loadedRowCount)
      .then(({ nextPeople, rowCount }) => {
        if (generation !== listGeneration.current) return;
        setPeople((current) => mergePeople(current, nextPeople));
        setLoadedRowCount((current) => current + rowCount);
        setHasMore(rowCount === CONNECTIONS_PAGE_SIZE);
      })
      .catch((error) => {
        reportError(error, { screen: "ProfileConnections", action: "load_more_connections" });
        if (generation !== listGeneration.current) return;
        setLoadMoreFailed(true);
      })
      .finally(() => setIsLoadingMore(false));
  }, [hasMore, isLoadingConnections, isLoadingMore, loadFailed, loadPage, loadedRowCount]);

  const visiblePeople = useMemo(() => {
    // On your own lists you are not one of the people (you cannot follow yourself).
    const allowed = withoutBlocked(people);
    const others = isOwnProfile ? allowed.filter((user) => user.userId !== profile.id) : allowed;
    return normalizedQuery
      ? others.filter((user) => user.name.toLowerCase().includes(normalizedQuery))
      : others;
  }, [isOwnProfile, people, normalizedQuery, profile.id, safetyVersion]);

  // Find people: your own Following list also searches everyone on Hungry (server side).
  const canFindPeople = isOwnProfile && isFollowingTab;
  const [foundPeople, setFoundPeople] = useState<UserProfileItem[]>([]);
  const [isFindingPeople, setIsFindingPeople] = useState(false);
  const [findPeopleFailed, setFindPeopleFailed] = useState(false);
  useEffect(() => {
    if (!canFindPeople || normalizedQuery.length < 2) {
      setFoundPeople([]);
      setIsFindingPeople(false);
      setFindPeopleFailed(false);
      return;
    }
    let isActive = true;
    setIsFindingPeople(true);
    setFindPeopleFailed(false);
    const timer = setTimeout(() => {
      void getHungryService()
        .social.searchProfiles(normalizedQuery, { limit: FIND_PEOPLE_LIMIT })
        .then((rows) => {
          if (isActive) setFoundPeople(toPersonItems(rows));
        })
        .catch((error) => {
          reportError(error, { screen: "ProfileConnections", action: "find_people" });
          if (!isActive) return;
          setFoundPeople([]);
          setFindPeopleFailed(true);
        })
        .finally(() => {
          if (isActive) setIsFindingPeople(false);
        });
    }, FIND_PEOPLE_DEBOUNCE_MS);
    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [canFindPeople, normalizedQuery]);
  const knownIds = useMemo(() => new Set(people.map((person) => person.userId)), [people]);
  // One batched read per page of people (and search results), never one per row.
  const scoredIds = useMemo(
    () =>
      [...people, ...foundPeople]
        .map((person) => person.userId)
        .filter((userId) => userId !== profile.id),
    [foundPeople, people, profile.id],
  );
  const tasteMatches = useTasteMatches(
    scoredIds,
    isAuthenticated && profile.id !== "guest-user" && !listsHidden,
  );
  // Best match first when there are scores to rank by; "Newest" keeps the server's order.
  const hasScores = Object.keys(tasteMatches).length > 0;
  const sortedPeople = useMemo(() => {
    if (sort !== "match" || !hasScores) return visiblePeople;
    return [...visiblePeople].sort(
      (a, b) => (tasteMatches[b.userId] ?? -1) - (tasteMatches[a.userId] ?? -1),
    );
  }, [hasScores, sort, tasteMatches, visiblePeople]);
  const newPeople = useMemo(
    () =>
      withoutBlocked(foundPeople).filter(
        (person) => !knownIds.has(person.userId) && person.userId !== profile.id,
      ),
    [foundPeople, knownIds, profile.id, safetyVersion],
  );

  const openPerson = useCallback(
    (person: UserProfileItem) =>
      rootNavigation.navigate("UserProfile", {
        authorName: person.name,
        authorAvatarUrl: person.avatarUrl,
        authorId: person.userId,
      }),
    [rootNavigation],
  );

  const removeFollower = useCallback(
    (person: UserProfileItem) => {
      const followAgain =
        profile.profileVisibility === "private"
          ? "They won't be told, and they'd need your approval to follow you again."
          : "They won't be told, and they can follow you again.";
      confirmAction({
        title: `Remove ${person.name}?`,
        message: followAgain,
        confirmLabel: "Remove",
        destructive: true,
        onConfirm: () => {
          void getHungryService()
            .social.removeFollower(person.userId)
            .then(() => {
              setPeople((current) => current.filter((item) => item.userId !== person.userId));
              // The server's rows after them move up by one, so the next page starts one earlier.
              setLoadedRowCount((current) => Math.max(0, current - 1));
              useUIStore
                .getState()
                .showToast({ message: `${person.name} no longer follows you.`, tone: "info" });
            })
            .catch((error) => {
              reportError(error, { screen: "ProfileConnections", action: "remove_follower" });
              useUIStore.getState().showToast({
                message: "Couldn't remove the follower. Please try again.",
                tone: "error",
              });
            });
        },
      });
    },
    [profile.profileVisibility],
  );

  const title = isFollowingTab ? "Following" : "Followers";
  const screenTitle = isOwnProfile ? "People" : targetDisplayName;
  const openFollowingTab = useCallback(() => setTab("following"), []);
  const emptyTitle = listsHidden
    ? "This account is private"
    : normalizedQuery
      ? "No matches"
      : isFollowingTab
        ? isOwnProfile
          ? "Find people to follow"
          : "Not following anyone yet"
        : "No followers yet";
  const emptyBody = listsHidden
    ? `Only ${targetDisplayName}'s approved followers can see this list.`
    : normalizedQuery
      ? hasMore || isLoadingMore
        ? "Still searching the people loaded so far."
        : `Nobody in ${title.toLowerCase()} matches "${searchQuery.trim()}".`
      : isFollowingTab
        ? isOwnProfile
          ? "Search by name to follow friends and see what they rate."
          : `${targetDisplayName} isn't following anyone yet.`
        : isOwnProfile
          ? "You don't have any followers yet."
          : `${targetDisplayName} doesn't have any followers yet.`;
  const loadingTitle = isFollowingTab ? "Loading people you follow" : "Loading followers";

  const emptyComponent = isLoadingConnections ? (
    <View style={{ alignItems: "center", paddingTop: spacing[3], gap: spacing[2] }}>
      <ActivityIndicator color={palette.orange} accessibilityLabel={loadingTitle} />
    </View>
  ) : loadFailed ? (
    <View style={{ gap: spacing[3] }}>
      <EmptyState
        kind="error"
        title={`Couldn't load ${title.toLowerCase()}`}
        body="Check your connection and try again."
      />
      <Button
        label="Retry"
        variant="secondary"
        size="sm"
        onPress={() => setReloadKey((current) => current + 1)}
      />
    </View>
  ) : canFindPeople && normalizedQuery.length >= 2 ? null : (
    <EmptyState
      title={emptyTitle}
      body={emptyBody}
      icon={
        listsHidden || normalizedQuery ? (
          <AppSymbol
            name={listsHidden ? "profilePrivate" : "search"}
            size={36}
            weight="regular"
            color={palette.textSecondary}
          />
        ) : isFollowingTab ? (
          <FollowingEmptyIllustration testID="connections-empty-following-art" />
        ) : (
          <FollowersEmptyIllustration testID="connections-empty-followers-art" />
        )
      }
    />
  );

  const footerComponent = (
    <View style={{ gap: spacing[3] }}>
      {isLoadingMore ? <ActivityIndicator color={palette.orange} /> : null}
      {loadMoreFailed && !isLoadingMore ? (
        <View style={{ alignItems: "center", gap: spacing[2] }}>
          <AppText tone="secondary">Couldn&apos;t load more people.</AppText>
          <Button
            label="Retry"
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={loadMore}
          />
        </View>
      ) : null}
      {normalizedQuery && hasMore && !isLoadingConnections && !loadFailed ? (
        // The list pages in as you scroll; the search only sees the people loaded so far.
        <AppText variant="micro" tone="muted" style={{ textAlign: "center" }}>
          Search covers the {people.length} people loaded so far. Scroll to load more.
        </AppText>
      ) : null}
      {canFindPeople && normalizedQuery.length >= 2 ? (
        <View testID="find-people-results">
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
            {newPeople.length > 0 && !isFindingPeople ? (
              <PeopleFoundIllustration size={48} testID="find-people-art" />
            ) : null}
            <AppText variant="h3">People on Hungry</AppText>
          </View>
          {isFindingPeople ? (
            <ActivityIndicator color={palette.orange} accessibilityLabel="Searching people" />
          ) : findPeopleFailed ? (
            <AppText tone="secondary">Couldn&apos;t search people right now. Try again.</AppText>
          ) : newPeople.length === 0 ? (
            <AppText tone="secondary">No one new matches that name.</AppText>
          ) : (
            newPeople.map((person, index) => (
              <PersonRow
                key={person.userId}
                first={index === 0}
                person={person}
                viewerId={profile.id}
                tasteMatch={tasteMatches[person.userId]}
                rank={weeklyRanks.get(person.userId)}
                canRemove={false}
                onOpen={openPerson}
                onRemove={removeFollower}
              />
            ))
          )}
        </View>
      ) : null}
      {canFindPeople && !normalizedQuery && !isLoadingConnections && !loadFailed ? (
        // Beli-style: people with a palate like yours and people your follows follow.
        <PeopleSuggestionsSection
          excludeUserIds={knownIds}
          onOpen={(person) =>
            openPerson({
              userId: person.userId,
              name: person.displayName,
              avatarUrl: person.avatarUrl ?? "",
            })
          }
        />
      ) : null}
      {isOwnProfile && isAuthenticated && !isLoadingConnections ? (
        <Pressable
          testID="people-visibility-link"
          accessibilityRole="link"
          accessibilityLabel="Who can see your profile. Opens Settings"
          onPress={() => rootNavigation.navigate("Settings")}
          style={{
            alignItems: "center",
            alignSelf: "flex-start",
            flexDirection: "row",
            gap: spacing[1],
            minHeight: 44,
          }}
        >
          <AppSymbol name="profilePrivate" size={14} color={palette.textSecondary} />
          <AppText variant="bodySmall" tone="secondary">
            Who can see your profile
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );

  const tabOptions = [
    {
      value: "followers" as const,
      label: peopleTabLabel("Followers", followCounts?.followersCount),
      accessibilityLabel: peopleTabLabel("Followers", followCounts?.followersCount),
    },
    {
      value: "following" as const,
      label: peopleTabLabel("Following", followCounts?.followingCount),
      accessibilityLabel: peopleTabLabel("Following", followCounts?.followingCount),
    },
    ...(showFeedTab ? [{ value: "feed" as const, label: "Feed", accessibilityLabel: "Feed" }] : []),
  ];

  const requestsBanner =
    isOwnProfile && requestCount > 0 ? (
      <Pressable
        testID="people-requests-banner"
        accessibilityRole="button"
        accessibilityLabel={`${requestCount} follow ${requestCount === 1 ? "request" : "requests"}. Review them`}
        onPress={() => rootNavigation.navigate("FollowRequests")}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: pressed ? palette.bgSoft : palette.orangeLight,
          borderRadius: 12,
          flexDirection: "row",
          gap: spacing[3],
          minHeight: 48,
          paddingHorizontal: spacing[3],
        })}
      >
        <AppSymbol name="followRequests" size={20} color={palette.accentText} />
        <AppText variant="bodyBold" style={{ flex: 1 }}>
          {`${requestCount} follow ${requestCount === 1 ? "request" : "requests"}`}
        </AppText>
        <AppSymbol name="chevronRight" size={14} color={palette.textMuted} />
      </Pressable>
    ) : null;

  return (
    // The Feed tab scrolls with the shell; the two lists are their own virtualised lists.
    <ProfileScreenShell title={screenTitle} scroll={isFeedTab} testID="people-screen">
      <SegmentedControl
        testID="people-tabs"
        accessibilityLabel="Show followers, following or the feed"
        options={tabOptions}
        value={tab}
        onChange={(next) => {
          setSearchQuery("");
          setTab(next);
        }}
      />
      {requestsBanner}
      {isFeedTab ? (
        <FollowingFeedList
          navigation={rootNavigation}
          venueId={venueFilter?.venueId}
          venueName={venueFilter?.venueName}
          onClearVenue={() => setVenueFilter(undefined)}
          onFindPeople={openFollowingTab}
        />
      ) : (
        <>
          <Input
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={
              canFindPeople ? "Search or find people..." : `Search ${title.toLowerCase()}...`
            }
            accessibilityLabel={`Search ${title.toLowerCase()}`}
            leftIcon={
              <AppSymbol name="search" size={18} weight="regular" color={palette.textMuted} />
            }
            autoCapitalize="none"
            autoCorrect={false}
          />
          {hasScores && visiblePeople.length > 1 ? (
            <View style={{ flexDirection: "row", gap: spacing[2] }}>
              <Chip
                label="Best match"
                selected={sort === "match"}
                onPress={() => setSort("match")}
              />
              <Chip label="Newest" selected={sort === "newest"} onPress={() => setSort("newest")} />
            </View>
          ) : null}
          <FlatList
            style={{ flex: 1 }}
            data={isLoadingConnections || loadFailed ? [] : sortedPeople}
            keyExtractor={(person) => person.userId}
            renderItem={({ item, index }) => (
              <PersonRow
                first={index === 0}
                person={item}
                viewerId={profile.id}
                tasteMatch={tasteMatches[item.userId]}
                rank={weeklyRanks.get(item.userId)}
                canRemove={isOwnProfile && !isFollowingTab}
                onOpen={openPerson}
                onRemove={removeFollower}
              />
            )}
            ListEmptyComponent={emptyComponent}
            ListFooterComponent={footerComponent}
            ListFooterComponentStyle={{ paddingTop: spacing[3] }}
            onEndReached={loadMoreFailed ? undefined : loadMore}
            onEndReachedThreshold={0.5}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: spacing[8] }}
          />
        </>
      )}
    </ProfileScreenShell>
  );
}

export function FollowersScreen(props: Props) {
  return <ProfileConnectionsScreen {...props} />;
}

export function FollowingScreen(props: Props) {
  return <ProfileConnectionsScreen {...props} />;
}

/** Your own People on the Feed tab (the FollowingFeed route and the daily digest push). */
export function PeopleFeedScreen(props: Props) {
  return <ProfileConnectionsScreen {...props} />;
}
