import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { FoodPortfolioSection } from "@/components/foodPortfolio/FoodPortfolioSection";
import { FavouriteDishesRow } from "@/components/profile/FavouriteDishesRow";
import { ProfileReviewCard } from "@/components/profile/ProfileReviewCard";
import { ProfileStatRow, type ProfileStat } from "@/components/profile/ProfileStatRow";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Avatar,
  Button,
  EmptyState,
  SegmentedControl,
} from "@/components/ui";
import { getRootNavigation } from "@/app/navigation/getRootNavigation";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { formatItemCount } from "@/features/checklistPortfolio/listLabels";
import { FollowPillButton } from "@/components/social/FollowPillButton";
import { listSharedStallPosts, mergeStallPosts } from "@/features/social/sharedStallPosts";
import { shareProfileLink } from "@/features/share/profileShare";
import { biteToStallPost } from "@/lib/services/postTransforms";
import { promptContentSafetyActions } from "@/lib/security/communitySafety";
import { useProfileStore } from "@/store/useProfileStore";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { formatMemberSince } from "@/features/profile/relativeDate";
import { pluralLabel } from "@/features/profile/plural";
import { useProfileFavouriteDishes } from "@/features/profile/useProfileFavouriteDishes";
import { useReviewDishDetails } from "@/features/profile/useReviewDishDetails";
import { useFollowPress } from "@/features/profile/useFollowPress";
import {
  followButtonLabel as followButtonWords,
  followedByLine,
  tasteMatchLabel,
} from "@/features/social/relationship";
import { useProfileRelationship } from "@/features/social/useProfileRelationship";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { PublicUserProfile, Review, StallPost } from "@/types/domain";
import { ProfileGridSkeleton, ProfileReviewsSkeleton } from "./ProfileGridSkeleton";
import { ProfileScreenShell } from "./ProfileScreenShell";
import { LockHeartIllustration } from "@/components/icons/food/PlaceIllustrations";

type UserProfileContentProps = {
  navigation: any;
  /** Empty when opened from a user/:id link; the public profile fills it in. */
  authorName: string;
  authorAvatarUrl?: string;
  authorId?: string;
};
/** Posts per server page; matches listUserPosts' default page size. */
const USER_POSTS_PAGE_SIZE = 60;
/** Reviews per server page. */
const USER_REVIEWS_PAGE_SIZE = 50;
/** The posts feed is archived: without it there is no Posts tab and no post reads. */
const showPosts = () => FEATURE_FLAGS.socialFeedEnabled;

function haveSamePosts(left: StallPost[], right: StallPost[]) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i];
    const b = right[i];
    if (
      a.id !== b.id ||
      a.authorId !== b.authorId ||
      a.authorName !== b.authorName ||
      a.createdAt !== b.createdAt ||
      a.venueId !== b.venueId
    ) {
      return false;
    }
  }
  return true;
}

export function UserProfileContent({
  navigation,
  authorName: authorNameParam,
  authorAvatarUrl,
  authorId,
}: UserProfileContentProps) {
  const { componentRadii, palette, radii, shadows, spacing } = useHungryTheme();
  const repository = getDataRepository();
  const rootNavigation = getRootNavigation(navigation);
  const followedUserIds = useSocialStore((state) => state.followedUserIds);
  const followPress = useFollowPress();
  const setFollowedUserId = useSocialStore((state) => state.setFollowedUserId);
  const requestedUserIds = useSocialStore((state) => state.requestedUserIds);
  const setFollowRequested = useSocialStore((state) => state.setFollowRequested);
  const showToast = useUIStore((state) => state.showToast);
  const [activeTab, setActiveTab] = useState<"posts" | "reviews">(() =>
    showPosts() ? "posts" : "reviews",
  );
  const [posts, setPosts] = useState<StallPost[]>([]);
  // Server rows fetched so far (offset for the next page) and whether another page may exist.
  const [loadedPostRows, setLoadedPostRows] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false);
  const [postsLoadFailed, setPostsLoadFailed] = useState(false);
  // Empty lists show a skeleton until the first read finishes, so "No posts yet" never flashes.
  const [postsLoaded, setPostsLoaded] = useState(false);
  const [postsReloadKey, setPostsReloadKey] = useState(0);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loadedReviewRows, setLoadedReviewRows] = useState(0);
  const [hasMoreReviews, setHasMoreReviews] = useState(false);
  const [isLoadingMoreReviews, setIsLoadingMoreReviews] = useState(false);
  const [reviewsLoadFailed, setReviewsLoadFailed] = useState(false);
  const [reviewsLoaded, setReviewsLoaded] = useState(false);
  const [reviewsReloadKey, setReviewsReloadKey] = useState(0);
  // Server follow counts (null when the server hides them) plus whether the server already had
  // the viewer following this user, so a local follow/unfollow afterwards can adjust the
  // follower count without refetching.
  const [serverFollowState, setServerFollowState] = useState<{
    userId: string;
    followersCount: number | null;
    followingCount: number | null;
    viewerIsFollowing: boolean;
  } | null>(null);

  // Posts, reviews and follows are matched only by account id: display names are not unique.
  const normalizedAuthorId = authorId?.trim() || undefined;
  // Name, avatar and bio from public_profiles (RLS hides private accounts from non-followers).
  const [publicProfile, setPublicProfile] = useState<PublicUserProfile | null>(null);
  // "missing": the account does not exist, was deleted, or is hidden from this viewer.
  const [publicProfileStatus, setPublicProfileStatus] = useState<
    "loading" | "loaded" | "missing" | "failed"
  >("loading");
  const [publicProfileReloadKey, setPublicProfileReloadKey] = useState(0);
  useEffect(() => {
    if (!normalizedAuthorId) return;
    let isMounted = true;
    setPublicProfileStatus("loading");
    void getHungryService()
      .profile.getPublicProfile(normalizedAuthorId)
      .then((row) => {
        if (!isMounted) return;
        setPublicProfile(row ?? null);
        setPublicProfileStatus(row ? "loaded" : "missing");
      })
      .catch((error) => {
        reportError(error, { screen: "UserProfile", action: "load_public_profile" });
        if (isMounted) setPublicProfileStatus("failed");
      });
    return () => {
      isMounted = false;
    };
  }, [normalizedAuthorId, publicProfileReloadKey]);
  const authorName =
    authorNameParam.trim() ||
    publicProfile?.displayName?.trim() ||
    (publicProfileStatus === "loading" ? "Profile" : "Hungry member");
  const authorBio = publicProfile?.id === normalizedAuthorId ? publicProfile?.bio : undefined;
  const resolvedAuthorId = normalizedAuthorId;
  const viewerId = useProfileStore((state) => state.profile.id);
  const isViewerSignedIn = useSessionStore((state) => state.isAuthenticated);
  // Your own posts can link here: never offer Follow, Report or Block on yourself.
  const isSelf = Boolean(resolvedAuthorId && resolvedAuthorId === viewerId);

  // Counted once the profile is on screen: not while loading, and not for a missing profile.
  const profileViewedIsPrivateLocked =
    publicProfile?.isPrivate === true && publicProfile.canViewContent !== true;
  const profileViewTrackedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!resolvedAuthorId || isSelf || publicProfileStatus !== "loaded") return;
    if (profileViewTrackedRef.current === resolvedAuthorId) return;
    profileViewTrackedRef.current = resolvedAuthorId;
    trackAnalyticsEvent("profile_viewed", {
      self: false,
      target_user_id: resolvedAuthorId,
      source: "navigation",
      is_private_locked:
        profileViewedIsPrivateLocked &&
        !useSocialStore.getState().followedUserIds[resolvedAuthorId],
    });
  }, [isSelf, profileViewedIsPrivateLocked, publicProfileStatus, resolvedAuthorId]);

  const openProfileConnections = useCallback(
    (target: "UserFollowers" | "UserFollowing") => {
      if (!resolvedAuthorId) return;
      // Root routes, so Back returns to this profile instead of switching to the Profile tab.
      rootNavigation.navigate(target, { userId: resolvedAuthorId, userDisplayName: authorName });
    },
    [authorName, resolvedAuthorId, rootNavigation],
  );

  const loadAuthorPosts = useCallback(
    (offset: number) =>
      getHungryService()
        .social.listUserPosts(normalizedAuthorId as string, {
          limit: USER_POSTS_PAGE_SIZE,
          offset,
        })
        .then((bites) => ({
          rowCount: bites.length,
          nextPosts: bites.map((bite) =>
            biteToStallPost(bite, { authorAvatarUrl: bite.authorAvatar }),
          ),
        })),
    [normalizedAuthorId],
  );

  useEffect(() => {
    if (!normalizedAuthorId || !showPosts()) return;
    let isMounted = true;
    setPostsLoadFailed(false);
    void (async () => {
      const [sharedPosts, authorPage] = await Promise.all([
        listSharedStallPosts(repository).catch(() => [] as StallPost[]),
        loadAuthorPosts(0).catch(() => null),
      ]);
      if (!isMounted) return;
      const matchingSharedPosts = sharedPosts.filter(
        (post) => post.authorId === normalizedAuthorId,
      );
      const nextPosts = mergeStallPosts(authorPage?.nextPosts ?? [], matchingSharedPosts);
      setPosts((current) => (haveSamePosts(current, nextPosts) ? current : nextPosts));
      setPostsLoadFailed(authorPage === null);
      setPostsLoaded(true);
      setLoadedPostRows(authorPage?.rowCount ?? 0);
      setHasMorePosts(authorPage?.rowCount === USER_POSTS_PAGE_SIZE);
    })();

    return () => {
      isMounted = false;
    };
  }, [loadAuthorPosts, normalizedAuthorId, postsReloadKey, repository]);

  const loadMorePosts = () => {
    if (isLoadingMorePosts || !hasMorePosts) return;
    setIsLoadingMorePosts(true);
    void loadAuthorPosts(loadedPostRows)
      .then(({ nextPosts, rowCount }) => {
        setPosts((current) => mergeStallPosts(current, nextPosts));
        setLoadedPostRows((current) => current + rowCount);
        setHasMorePosts(rowCount === USER_POSTS_PAGE_SIZE);
      })
      .catch((error) => {
        reportError(error, { screen: "UserProfile", action: "load_more_posts" });
        showToast({ message: "Couldn't load more posts. Try again.", tone: "error" });
      })
      .finally(() => setIsLoadingMorePosts(false));
  };

  // The Reviews tab lists this user's own dish reviews from the server, a page at a time.
  const loadAuthorReviews = useCallback(
    (offset: number) =>
      getHungryService().reviews.getUserReviews(normalizedAuthorId as string, {
        limit: USER_REVIEWS_PAGE_SIZE,
        offset,
      }),
    [normalizedAuthorId],
  );

  useEffect(() => {
    if (!normalizedAuthorId) return;
    let isMounted = true;
    setReviewsLoadFailed(false);
    void loadAuthorReviews(0)
      .then((rows) => {
        if (!isMounted) return;
        setReviews(rows);
        setLoadedReviewRows(rows.length);
        setHasMoreReviews(rows.length === USER_REVIEWS_PAGE_SIZE);
        setReviewsLoaded(true);
      })
      .catch((error) => {
        reportError(error, { screen: "UserProfile", action: "load_reviews" });
        if (!isMounted) return;
        setReviewsLoadFailed(true);
        setReviewsLoaded(true);
      });
    return () => {
      isMounted = false;
    };
  }, [loadAuthorReviews, normalizedAuthorId, reviewsReloadKey]);

  const loadMoreReviews = () => {
    if (isLoadingMoreReviews || !hasMoreReviews) return;
    setIsLoadingMoreReviews(true);
    void loadAuthorReviews(loadedReviewRows)
      .then((rows) => {
        setReviews((current) => {
          const seen = new Set(current.map((review) => review.id));
          return [...current, ...rows.filter((review) => !seen.has(review.id))];
        });
        setLoadedReviewRows((current) => current + rows.length);
        setHasMoreReviews(rows.length === USER_REVIEWS_PAGE_SIZE);
      })
      .catch((error) => {
        reportError(error, { screen: "UserProfile", action: "load_more_reviews" });
        showToast({ message: "Couldn't load more reviews. Try again.", tone: "error" });
      })
      .finally(() => setIsLoadingMoreReviews(false));
  };

  // One batched dish lookup for every review card on screen.
  const { infoFor: reviewDishInfo } = useReviewDishDetails(reviews);

  const resolvedAuthorAvatarUrl = useMemo(() => {
    if (authorAvatarUrl?.trim()) return authorAvatarUrl.trim();
    if (publicProfile?.avatarUrl?.trim()) return publicProfile.avatarUrl.trim();
    return posts.find((post) => post.authorAvatarUrl?.trim())?.authorAvatarUrl?.trim() ?? "";
  }, [authorAvatarUrl, posts, publicProfile]);

  useEffect(() => {
    if (!resolvedAuthorId) return;
    let isActive = true;
    const service = getHungryService().social;
    setServerFollowState(null);
    // A follow made while the status is still being read is newer than that answer.
    const before = useSocialStore.getState();
    const wasFollowing = Boolean(before.followedUserIds[resolvedAuthorId]);
    const wasRequested = Boolean(before.requestedUserIds[resolvedAuthorId]);

    // Counts and follow status are separate reads: a failed counts read must not leave a stale
    // "Following" from storage uncorrected, and a failed status read keeps the counts.
    void Promise.all([
      service.getFollowCounts(resolvedAuthorId).catch((error: unknown) => {
        reportError(error, { screen: "UserProfile", action: "load_follow_counts" });
        return null;
      }),
      service.getFollowStatus(resolvedAuthorId).then(
        (status) => {
          const now = useSocialStore.getState();
          const isUntouched =
            Boolean(now.followedUserIds[resolvedAuthorId]) === wasFollowing &&
            Boolean(now.requestedUserIds[resolvedAuthorId]) === wasRequested;
          // The server wins both ways, so a stale persisted follow is cleared too.
          if (isActive && isUntouched) {
            setFollowedUserId(resolvedAuthorId, status === "approved");
            setFollowRequested(resolvedAuthorId, status === "pending");
          }
          return status;
        },
        (error: unknown) => {
          reportError(error, { screen: "UserProfile", action: "load_follow_status" });
          return null;
        },
      ),
    ]).then(([counts, serverFollowStatus]) => {
      if (!isActive) return;
      const serverIsFollowing =
        serverFollowStatus === null ? null : serverFollowStatus === "approved";
      const viewerIsFollowing =
        serverIsFollowing ?? Boolean(useSocialStore.getState().followedUserIds[resolvedAuthorId]);
      setServerFollowState({
        userId: resolvedAuthorId,
        followersCount: counts?.followersCount ?? null,
        followingCount: counts?.followingCount ?? null,
        viewerIsFollowing,
      });
    });

    return () => {
      isActive = false;
    };
  }, [resolvedAuthorId, setFollowRequested, setFollowedUserId]);

  // null while loading (shows a skeleton). With more pages to load, the server's counter
  // (distinct dishes reviewed) when it has one, otherwise "50+".
  const reviewCount = !reviewsLoaded
    ? null
    : hasMoreReviews
      ? publicProfile?.dishesReviewed !== undefined
        ? Math.max(publicProfile.dishesReviewed, reviews.length)
        : `${reviews.length}+`
      : reviews.length;
  // The server counts stalls the same way as your own Stalls stat (tried or reviewed). Without
  // it (mock data), fall back to the venues of the posts (or, with no posts feed, the reviews)
  // loaded so far.
  const fallbackVenueSource = showPosts()
    ? postsLoaded
      ? posts.map((post) => post.venueId)
      : null
    : reviewsLoaded
      ? reviews.map((review) => review.venueId)
      : null;
  const stallsCount =
    publicProfile?.stallsVisited ??
    (fallbackVenueSource && publicProfileStatus !== "loading"
      ? new Set(fallbackVenueSource.filter(Boolean)).size
      : null);
  const isFollowingAuthor = resolvedAuthorId ? Boolean(followedUserIds[resolvedAuthorId]) : false;
  // Pending request to a private account: tapping again cancels it.
  const isFollowRequested = Boolean(
    resolvedAuthorId && !isFollowingAuthor && requestedUserIds[resolvedAuthorId],
  );
  const isFollowMuted = isFollowingAuthor || isFollowRequested;
  const canShowFollowButton = Boolean(resolvedAuthorId) && !isSelf;
  // "Follows you" and "Followed by Mei and 2 others you follow" (signed in, follows on).
  const relationship = useProfileRelationship(
    resolvedAuthorId,
    canShowFollowButton && FEATURE_FLAGS.followConnectionsEnabled && isViewerSignedIn,
    isFollowingAuthor,
  );
  const followsYou = relationship?.followsYou === true;
  const followedBy = followedByLine(relationship);
  const followButtonLabel = followButtonWords({
    isFollowing: isFollowingAuthor,
    isRequested: isFollowRequested,
    followsYou,
  });
  // All Hungry accounts are public; keep block/deactivation hiding via canReadContent.
  const isPrivateLocked = publicProfile?.canViewContent === false;
  const canReadContent = publicProfileStatus === "loaded" && !isSelf && !isPrivateLocked;
  const [authorLists, setAuthorLists] = useState<
    { id: string; name: string; visibility: string; itemCount?: number }[]
  >([]);
  useEffect(() => {
    if (!canReadContent || !resolvedAuthorId) {
      setAuthorLists([]);
      return;
    }
    let active = true;
    void getHungryService()
      .portfolio?.getPortfolios({ userId: resolvedAuthorId })
      .then((lists) => {
        if (!active || !Array.isArray(lists)) return;
        const visible = lists.filter(
          (item) =>
            item.visibility === "public" ||
            (item.visibility === "followers_only" && isFollowingAuthor),
        );
        setAuthorLists(visible);
      })
      .catch(() => {
        if (active) setAuthorLists([]);
      });
    return () => {
      active = false;
    };
  }, [canReadContent, resolvedAuthorId, isFollowingAuthor]);
  const [shareableAuthorId, setShareableAuthorId] = useState<string>();
  useEffect(() => {
    if (!canReadContent || !resolvedAuthorId || publicProfile?.isPrivate) return;
    let active = true;
    void getHungryService()
      .reviews.getProfileEntrySummary?.(resolvedAuthorId)
      .then((summary) => {
        if (active) setShareableAuthorId(summary?.hasPublic ? resolvedAuthorId : undefined);
      })
      .catch((error: unknown) =>
        reportError(error, { screen: "UserProfile", action: "load_entry_summary" }),
      );
    return () => {
      active = false;
    };
  }, [canReadContent, resolvedAuthorId, publicProfile?.isPrivate]);
  const { dishIds: pinnedDishIds } = useProfileFavouriteDishes(resolvedAuthorId, canReadContent);
  // How close their taste is to yours; null (and hidden) when the server has nothing to say.
  const [tasteMatch, setTasteMatch] = useState<number | null>(null);
  useEffect(() => {
    setTasteMatch(null);
    if (!resolvedAuthorId || !canReadContent || !isViewerSignedIn) return;
    let isMounted = true;
    void getHungryService()
      .profile.getTasteMatch(resolvedAuthorId)
      .then((score) => {
        if (isMounted) setTasteMatch(score);
      })
      .catch((error) => {
        reportError(error, { screen: "UserProfile", action: "load_taste_match" });
      });
    return () => {
      isMounted = false;
    };
  }, [canReadContent, isViewerSignedIn, resolvedAuthorId]);
  const memberSince =
    publicProfile?.id === resolvedAuthorId && publicProfile?.createdAt
      ? formatMemberSince(publicProfile.createdAt)
      : "";
  const handleFollowPress = () => {
    if (!resolvedAuthorId) return;
    followPress({
      userId: resolvedAuthorId,
      name: authorName,
      avatarUrl: authorAvatarUrl,
      isPrivate: publicProfile?.id === resolvedAuthorId && publicProfile.isPrivate === true,
    });
  };
  const openProfileSafetyActions = () => {
    if (!resolvedAuthorId) return;
    promptContentSafetyActions({
      targetType: "profile",
      targetId: resolvedAuthorId,
      authorName,
      authorId: resolvedAuthorId,
      label: "profile",
      onBlocked: () => {
        setFollowedUserId(resolvedAuthorId, false);
        if (navigation?.canGoBack?.()) navigation.goBack();
      },
    });
  };
  const loadedFollowState =
    serverFollowState && serverFollowState.userId === resolvedAuthorId ? serverFollowState : null;
  // No account id (name-only author): there is no server follow data to show.
  // "–" when the server hides the counts (blocked, or an older backend); never a made-up 0.
  const followersCount: number | string | null = !resolvedAuthorId
    ? 0
    : loadedFollowState
      ? loadedFollowState.followersCount === null
        ? "–"
        : Math.max(
            0,
            loadedFollowState.followersCount +
              (isFollowingAuthor === loadedFollowState.viewerIsFollowing
                ? 0
                : isFollowingAuthor
                  ? 1
                  : -1),
          )
      : null;
  const followingCount: number | string | null = !resolvedAuthorId
    ? 0
    : loadedFollowState
      ? (loadedFollowState.followingCount ?? "–")
      : null;

  const activeTitle = activeTab === "posts" ? "Post" : "Review";
  const activeItemsCount = activeTab === "posts" ? posts.length : reviews.length;

  const followStats: ProfileStat[] = FEATURE_FLAGS.followConnectionsEnabled
    ? [
        {
          key: "followers",
          label: pluralLabel(followersCount, "Follower"),
          value: followersCount,
          accessibilityHint: `Opens ${authorName}'s followers`,
          onPress: () => openProfileConnections("UserFollowers"),
        },
        {
          key: "following",
          label: "Following",
          value: followingCount,
          accessibilityHint: `Opens the people ${authorName} follows`,
          onPress: () => openProfileConnections("UserFollowing"),
        },
      ]
    : [];
  const reviewsStat: ProfileStat = {
    key: "reviews",
    label: pluralLabel(reviewCount, "Review"),
    value: reviewCount,
    accessibilityHint: `Shows ${authorName}'s reviews`,
    onPress: () => setActiveTab("reviews"),
  };
  // A private account you do not follow shows only the follow counts. With the Food Portfolio the
  // row reads Reviews, Followers, Following; the Portfolio's own row carries Dishes, Stalls and
  // Rank. Without it, the stalls count closes the row (the visited-stalls list is never shown).
  const stats: ProfileStat[] = (
    isPrivateLocked
      ? followStats
      : FEATURE_FLAGS.foodPortfolioEnabled
        ? [reviewsStat, ...followStats]
        : [reviewsStat, ...followStats, { key: "stalls", label: "Stalls", value: stallsCount }]
  ).filter((stat) => stat.key === "followers" || stat.key === "following" || stat.value !== 0);

  // A wrong or deleted id (or an account hidden from this viewer) is not a profile: no fake
  // "Hungry member" with a Follow button. A failed read keeps the name from the link, if any.
  if (
    resolvedAuthorId &&
    (publicProfileStatus === "missing" ||
      (publicProfileStatus === "failed" && !authorNameParam.trim()))
  ) {
    const failed = publicProfileStatus === "failed";
    return (
      <ProfileScreenShell title="Profile">
        <EmptyState
          title={failed ? "Couldn't load this profile" : "Profile not found"}
          body={
            failed
              ? "Check your connection and try again."
              : "This profile doesn't exist or isn't available."
          }
          icon={
            <AppSymbol name="noPosts" size={36} weight="regular" color={palette.textSecondary} />
          }
          ctaLabel={failed ? "Retry" : undefined}
          onPress={failed ? () => setPublicProfileReloadKey((key) => key + 1) : undefined}
        />
      </ProfileScreenShell>
    );
  }

  return (
    <ProfileScreenShell
      title="Profile"
      headerRight={
        resolvedAuthorId && !isSelf ? (
          <View style={{ flexDirection: "row" }}>
            {canReadContent &&
            !publicProfile?.isPrivate &&
            shareableAuthorId === resolvedAuthorId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Share ${authorName}'s profile`}
                accessibilityHint="Shares a link to this Hungry profile"
                hitSlop={8}
                onPress={() =>
                  void shareProfileLink(resolvedAuthorId, authorName).catch((error) =>
                    reportError(error, { screen: "UserProfile", action: "share_profile" }),
                  )
                }
                style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
              >
                <AppSymbol name="share" size={20} color={palette.text} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`More options for ${authorName}`}
              accessibilityHint="Report or block this user"
              hitSlop={8}
              onPress={openProfileSafetyActions}
              style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
            >
              <AppSymbol name="moreActions" size={24} weight="regular" color={palette.text} />
            </Pressable>
          </View>
        ) : undefined
      }
    >
      <View style={{ gap: spacing[4], paddingBottom: spacing[8] }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing[4],
          }}
        >
          <View style={{ position: "relative" }}>
            <View
              style={[
                shadows.card,
                {
                  alignItems: "center",
                  backgroundColor: palette.orangeLight,
                  borderRadius: radii.pill,
                  height: spacing[20],
                  justifyContent: "center",
                  width: spacing[20],
                  borderWidth: 2,
                  borderColor: palette.surface,
                },
              ]}
            >
              {/* 76 inside the 80pt ring and its 2pt border on each side. */}
              <Avatar name={authorName} uri={resolvedAuthorAvatarUrl} size={spacing[20] - 4} />
            </View>
          </View>

          <View style={{ flex: 1, gap: spacing[1] }}>
            <AppText variant="displaySm" accessibilityRole="header" numberOfLines={2}>
              {authorName}
            </AppText>
            {authorBio ? (
              <AppText variant="bodySmall" tone="secondary">
                {authorBio}
              </AppText>
            ) : null}
            {followsYou ? (
              <View
                testID="user-profile-follows-you"
                style={{
                  alignSelf: "flex-start",
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.pill,
                  paddingHorizontal: spacing[2],
                  paddingVertical: 2,
                }}
              >
                <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                  Follows you
                </AppText>
              </View>
            ) : null}
            {tasteMatch !== null ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${tasteMatchLabel(tasteMatch)} with your taste`}
                accessibilityHint={`Compares your palate with ${authorName}'s`}
                onPress={() =>
                  rootNavigation.navigate("TasteCompare", {
                    userId: resolvedAuthorId,
                    userDisplayName: authorName,
                  })
                }
                testID="user-profile-taste-match"
                style={{
                  alignSelf: "flex-start",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  minHeight: 44,
                }}
              >
                <AppSymbol name="tasteFingerprint" size={14} color={palette.accentText} />
                <AppText variant="micro" tone="accent" style={{ fontWeight: "700" }}>
                  {tasteMatchLabel(tasteMatch)}
                </AppText>
                <AppSymbol name="chevronRight" size={12} color={palette.accentText} />
              </Pressable>
            ) : null}
            {memberSince ? (
              <AppText variant="micro" tone="secondary" testID="user-profile-meta">
                {`Member since ${memberSince}`}
              </AppText>
            ) : null}
            {canShowFollowButton ? (
              <FollowPillButton
                label={followButtonLabel}
                accessibilityLabel={
                  isFollowRequested
                    ? `Follow request sent to ${authorName}`
                    : `${followButtonLabel} ${authorName}`
                }
                accessibilityHint={isFollowRequested ? "Cancels your follow request" : undefined}
                muted={isFollowMuted}
                minWidth={92}
                onPress={handleFollowPress}
                style={{ marginTop: spacing[1], alignSelf: "flex-start" }}
              />
            ) : null}
          </View>
        </View>

        {!resolvedAuthorId ? (
          // Without an account id there is no reliable way to tell whose posts these are.
          <EmptyState
            title="Profile unavailable"
            body={`We can't open ${authorName}'s profile right now.`}
            icon={
              <AppSymbol name="noPosts" size={36} weight="regular" color={palette.textSecondary} />
            }
          />
        ) : (
          <>
            {followedBy ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={followedBy}
                accessibilityHint={`Opens ${authorName}'s followers`}
                onPress={() => openProfileConnections("UserFollowers")}
                testID="user-profile-followed-by"
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: spacing[2],
                  minHeight: 44,
                }}
              >
                <AppSymbol name="people" size={16} color={palette.textSecondary} />
                <AppText variant="bodySmall" tone="secondary" style={{ flex: 1 }} numberOfLines={2}>
                  {followedBy}
                </AppText>
              </Pressable>
            ) : null}
            <ProfileStatRow stats={stats} testID="user-profile-stats" />

            {isPrivateLocked ? (
              <EmptyState
                title="This account is private"
                body={
                  FEATURE_FLAGS.foodPortfolioEnabled
                    ? `Follow ${authorName} to see their Food Portfolio and reviews.`
                    : showPosts()
                      ? `Follow ${authorName} to see their posts and reviews.`
                      : `Follow ${authorName} to see their reviews.`
                }
                icon={<LockHeartIllustration testID="private-profile-art" />}
              />
            ) : publicProfileStatus === "loading" ? (
              <ProfileGridSkeleton />
            ) : (
              <View style={{ gap: spacing[4], marginTop: spacing[2] }}>
                {publicProfileStatus === "failed" ? (
                  // The name came from the page before; their bio, lists and pins are missing.
                  <View style={{ gap: spacing[2] }} testID="user-profile-failed">
                    <AppText tone="secondary">
                      Couldn&apos;t load all of this profile. Check your connection.
                    </AppText>
                    <Button
                      label="Try again"
                      variant="secondary"
                      size="sm"
                      onPress={() => setPublicProfileReloadKey((key) => key + 1)}
                    />
                  </View>
                ) : null}
                {/* Their posted dishes, top three and stalls (Food Portfolio flag). */}
                <FoodPortfolioSection
                  userId={resolvedAuthorId}
                  ownerName={authorName}
                  isSelf={false}
                  navigation={rootNavigation}
                />
                <FavouriteDishesRow
                  dishIds={pinnedDishIds}
                  onOpenDish={(dishId) =>
                    rootNavigation.navigate("DishDetail", { dishId, source: "user_profile" })
                  }
                />
                {authorLists.length > 0 ? (
                  <View style={{ gap: spacing[2] }}>
                    <AppText variant="h2">Lists</AppText>
                    <View style={{ gap: spacing[2] }}>
                      {authorLists.map((list) => (
                        <Pressable
                          key={list.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Open list ${list.name}`}
                          onPress={() =>
                            rootNavigation.navigate("PortfolioPublicView", { portfolioId: list.id })
                          }
                          style={{
                            borderColor: palette.border,
                            borderRadius: radii.md,
                            borderWidth: 1,
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingHorizontal: spacing[3],
                            paddingVertical: spacing[3],
                            minHeight: 48,
                          }}
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            <AppText variant="bodyBold" numberOfLines={1}>
                              {list.name}
                            </AppText>
                            <AppText variant="micro" tone="secondary">
                              {list.visibility === "followers_only" ? "Followers only" : "Public"}
                              {typeof list.itemCount === "number"
                                ? ` · ${formatItemCount(list.itemCount)}`
                                : ""}
                            </AppText>
                          </View>
                          <AppSymbol name="chevronRight" size={16} color={palette.textSecondary} />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
                <AppText variant="h2">{activeTab === "posts" ? "Posts" : "Reviews"}</AppText>
                {showPosts() ? (
                  <SegmentedControl
                    accessibilityLabel="Profile content tabs"
                    options={[
                      { value: "posts", label: "Posts", accessibilityLabel: "Show posts" },
                      { value: "reviews", label: "Reviews", accessibilityLabel: "Show reviews" },
                    ]}
                    value={activeTab}
                    onChange={setActiveTab}
                  />
                ) : null}

                {activeItemsCount > 0 ? (
                  activeTab === "posts" ? (
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        marginHorizontal: -spacing[4],
                      }}
                    >
                      {posts.map((post) => {
                        const image = (
                          <AccessibleImage
                            source={{ uri: post.mediaUrl }}
                            decorative
                            style={{
                              width: "100%",
                              height: "100%",
                            }}
                            contentFit="cover"
                          />
                        );
                        // The post detail lives in Activity; with Activity off a tile is a photo.
                        return FEATURE_FLAGS.activityEnabled ? (
                          <Pressable
                            key={post.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Open post ${post.caption || post.id}`}
                            onPress={() =>
                              rootNavigation.navigate("ActivityPostDetail", {
                                postId: post.id,
                              })
                            }
                            style={{ width: "33.333%", aspectRatio: 1 }}
                          >
                            {image}
                          </Pressable>
                        ) : (
                          <View key={post.id} style={{ width: "33.333%", aspectRatio: 1 }}>
                            {image}
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    <View style={{ gap: spacing[3] }}>
                      {reviews.map((review, index) => (
                        <ProfileReviewCard
                          key={review.id}
                          review={review}
                          dish={reviewDishInfo(review.dishId)}
                          onOpenReview={() => {
                            trackAnalyticsEvent("profile_item_opened", {
                              kind: "review",
                              position: index,
                              source: "user_profile",
                            });
                            rootNavigation.navigate("ReviewDetail", { reviewId: review.id });
                          }}
                          onOpenStall={
                            review.venueId
                              ? () =>
                                  rootNavigation.navigate("StallDetail", {
                                    venueId: review.venueId as string,
                                  })
                              : undefined
                          }
                          onOpenDish={
                            review.dishId
                              ? () => {
                                  trackAnalyticsEvent("profile_item_opened", {
                                    kind: "review",
                                    position: index,
                                    source: "user_profile",
                                  });
                                  rootNavigation.navigate("DishDetail", {
                                    dishId: review.dishId as string,
                                    source: "user_profile",
                                  });
                                }
                              : undefined
                          }
                        />
                      ))}
                    </View>
                  )
                ) : activeTab === "posts" && !postsLoaded ? (
                  <ProfileGridSkeleton />
                ) : activeTab === "reviews" && !reviewsLoaded ? (
                  <ProfileReviewsSkeleton />
                ) : activeTab === "posts" && postsLoadFailed ? (
                  <EmptyState
                    title="Couldn't load posts"
                    body="Check your connection and try again."
                    icon={
                      <AppSymbol
                        name="noPosts"
                        size={36}
                        weight="regular"
                        color={palette.textSecondary}
                      />
                    }
                    ctaLabel="Retry"
                    onPress={() => {
                      setPostsLoaded(false);
                      setPostsReloadKey((key) => key + 1);
                    }}
                  />
                ) : activeTab === "reviews" && reviewsLoadFailed ? (
                  <EmptyState
                    title="Couldn't load reviews"
                    body="Check your connection and try again."
                    icon={
                      <AppSymbol
                        name="noPosts"
                        size={36}
                        weight="regular"
                        color={palette.textSecondary}
                      />
                    }
                    ctaLabel="Retry"
                    onPress={() => {
                      setReviewsLoaded(false);
                      setReviewsReloadKey((key) => key + 1);
                    }}
                  />
                ) : (
                  <EmptyState
                    title={`No ${activeTitle.toLowerCase()}s yet`}
                    body={
                      activeTab === "posts"
                        ? `${authorName} hasn't posted anything yet.`
                        : `${authorName} hasn't reviewed anything yet.`
                    }
                    icon={
                      <AppSymbol
                        name="noPosts"
                        size={36}
                        weight="regular"
                        color={palette.textSecondary}
                      />
                    }
                  />
                )}
                {activeTab === "reviews" && hasMoreReviews ? (
                  <Button
                    label="Load more"
                    variant="ghost"
                    size="sm"
                    loading={isLoadingMoreReviews}
                    onPress={loadMoreReviews}
                  />
                ) : null}
                {activeTab === "posts" && hasMorePosts ? (
                  <Button
                    label="Load more"
                    variant="ghost"
                    size="sm"
                    loading={isLoadingMorePosts}
                    onPress={loadMorePosts}
                  />
                ) : null}
              </View>
            )}
          </>
        )}
      </View>
    </ProfileScreenShell>
  );
}
