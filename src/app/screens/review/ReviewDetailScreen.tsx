/**
 * ReviewDetailScreen
 * One review on its own page: what a shared review link (usehungry.com/review/:id) opens.
 */
import { PortfolioLabel } from "@/components/foodPortfolio/PortfolioLabel";
import { useReviewPortfolioLabels } from "@/features/foodPortfolio/useReviewPortfolioLabels";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  ReviewModerationNotice,
  ReviewPhotoViewer,
  ReviewReaderActions,
} from "@/components/review";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Avatar,
  Button,
  EmptyState,
  IconButton,
  Screen,
  Skeleton,
} from "@/components/ui";
import { PersonFollowPill, peopleLinksEnabled } from "@/components/social/PersonFollowPill";
import { ReviewShareStudioModal } from "@/components/share/ReviewShareStudio";
import { webShareUrl } from "@/constants/links";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { useOwnReviewEditor } from "@/features/profile/useOwnReviewEditor";
import { shareReviewLink } from "@/features/review/shareReviewLink";
import { canShareCardImage } from "@/features/share/shareCardImage";
import { reportError } from "@/lib/monitoring/reportError";
import {
  isContentHiddenForSession,
  promptReviewSafetyActions,
} from "@/lib/security/communitySafety";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { RecentReviewFeedEntry } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";

type Props = NativeStackScreenProps<RootStackParamList, "ReviewDetail">;

/** Photo shape on the review page: 4 wide to 5 tall, the way the grid sells it. */
const HERO_ASPECT_RATIO = 4 / 5;

/**
 * The review's photos at full width, one at a time with dots under them. A tap opens the
 * full-screen viewer on that photo.
 */
function ReviewPhotoHero({
  photos,
  onOpen,
  onPhotoError,
}: {
  photos: string[];
  onOpen: (index: number) => void;
  onPhotoError: (url: string) => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const { width: windowWidth } = useWindowDimensions();
  // The page's own width once laid out; until then a width that fits a phone's screen padding.
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const [index, setIndex] = useState(0);
  const width = measuredWidth ?? Math.max(windowWidth - spacing[4] * 2, 1);
  const height = Math.round(width / HERO_ASPECT_RATIO);

  const handleLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && next !== measuredWidth) setMeasuredWidth(next);
  };
  const handleScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(event.nativeEvent.contentOffset.x / Math.max(width, 1)));
  };

  return (
    <View testID="review-photo-hero" onLayout={handleLayout} style={{ gap: spacing[2] }}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScrollEnd}
        style={{ borderRadius: radii.md, height, width: "100%" }}
      >
        {photos.map((uri, photoIndex) => (
          <Pressable
            key={`${photoIndex}:${uri}`}
            accessibilityRole="button"
            accessibilityLabel={`Open photo ${photoIndex + 1} of ${photos.length}`}
            onPress={() => onOpen(photoIndex)}
          >
            <AccessibleImage
              source={{ uri }}
              decorative
              style={{ backgroundColor: palette.bgSoft, height, width }}
              contentFit="cover"
              onError={() => onPhotoError(uri)}
            />
          </Pressable>
        ))}
      </ScrollView>
      {photos.length > 1 ? (
        <View
          accessibilityLabel={`Photo ${Math.min(index + 1, photos.length)} of ${photos.length}`}
          style={{ flexDirection: "row", gap: spacing[1.5], justifyContent: "center" }}
        >
          {photos.map((uri, dotIndex) => (
            <View
              key={`${dotIndex}:${uri}`}
              style={{
                backgroundColor: dotIndex === index ? palette.orange : palette.border,
                borderRadius: radii.pill,
                height: 6,
                width: 6,
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function ReviewDetailScreen({ navigation, route }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const { reviewId } = route.params;
  const viewerId = useProfileStore((state) => state.profile.id);
  const showToast = useUIStore((state) => state.showToast);
  const requireAccount = useRequireAccount();
  const [entry, setEntry] = useState<RecentReviewFeedEntry | null>(null);
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [shareStudioOpen, setShareStudioOpen] = useState(false);
  // Bumped after a report or block so the page re-checks whether the review is hidden.
  const [, setSafetyVersion] = useState(0);
  const loadedIdRef = useRef<string | null>(null);
  // A photo that can't load leaves the page and the full-screen viewer; the next read tries again.
  const [failedPhotos, setFailedPhotos] = useState<readonly string[]>([]);
  const handlePhotoError = useCallback(
    (url: string) =>
      setFailedPhotos((current) => (current.includes(url) ? current : [...current, url])),
    [],
  );

  // Loads on focus, so an edit made elsewhere (the dish page) shows on Back. Only the first
  // load (or a retry) shows the skeleton; a refocus refreshes in place.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const firstLoad = loadedIdRef.current !== reviewId;
      if (firstLoad) setState("loading");
      getHungryService()
        .reviews.getReviewById(reviewId)
        .then((found) => {
          if (cancelled) return;
          loadedIdRef.current = reviewId;
          setEntry(found);
          setFailedPhotos([]);
          setViewerIndex(null);
          setState("done");
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          reportError(error, { screen: "ReviewDetailScreen", action: "load_review" });
          // A failed refresh keeps the review on screen.
          if (firstLoad) setState("error");
        });
      return () => {
        cancelled = true;
      };
    }, [reviewId, attempt]),
  );

  const retry = useCallback(() => {
    loadedIdRef.current = null;
    setState("loading");
    setAttempt((current) => current + 1);
  }, []);
  const goHome = useCallback(() => navigation.navigate("Reviews"), [navigation]);
  const refreshSafety = useCallback(() => setSafetyVersion((current) => current + 1), []);

  const ownReviewEditor = useOwnReviewEditor({
    onUpdated: (updated) =>
      setEntry((current) =>
        current
          ? {
              ...current,
              review: { ...current.review, ...updated, editedAt: new Date().toISOString() },
            }
          : current,
      ),
    onDeleted: () => {
      setDeleted(true);
      if (navigation.canGoBack()) navigation.goBack();
    },
  });

  const review = entry?.review;
  const photos = review?.photos.filter((url) => !failedPhotos.includes(url)) ?? [];
  const portfolioLabels = useReviewPortfolioLabels(review ? [review.id] : []);
  const portfolioLabel = review ? portfolioLabels.get(review.id) : undefined;
  const hidden = review && isContentHiddenForSession({ id: review.id, authorId: review.authorId });
  const isOwn = Boolean(viewerId && review?.authorId && review.authorId === viewerId);
  const returnRoute = useMemo(() => ({ name: "ReviewDetail", params: { reviewId } }), [reviewId]);

  const openMenu = useCallback(() => {
    if (!review) return;
    if (isOwn) {
      ownReviewEditor.openActions(review);
      return;
    }
    if (!requireAccount("Sign in to report or block.", returnRoute)) return;
    promptReviewSafetyActions({
      reviewId: review.id,
      authorName: review.authorName,
      authorId: review.authorId,
      onHidden: refreshSafety,
      onBlocked: refreshSafety,
    });
  }, [isOwn, ownReviewEditor, refreshSafety, requireAccount, returnRoute, review]);

  if (state === "loading") {
    return (
      <Screen title="Review">
        <View accessibilityLabel="Loading review" style={{ gap: spacing[3] }}>
          <Skeleton width="100%" height={48} />
          <Skeleton width="100%" height={120} />
          <Skeleton width="60%" height={20} />
        </View>
      </Screen>
    );
  }

  if (state === "error") {
    return (
      <Screen title="Review">
        <EmptyState
          kind="error"
          title="Couldn't load this review"
          body="Check your connection and try again."
          ctaLabel="Try again"
          onPress={retry}
        />
      </Screen>
    );
  }

  if (!entry || !review || hidden || deleted) {
    return (
      <Screen title="Review">
        <EmptyState
          title="This review isn't available"
          body={
            hidden
              ? "You blocked or reported this review, so it's hidden for you."
              : deleted
                ? "You deleted this review."
                : "It may have been removed, or the link is wrong."
          }
          ctaLabel="See other reviews"
          onPress={goHome}
        />
      </Screen>
    );
  }

  const dateLabel = `${new Date(review.createdAt).toLocaleDateString("en-SG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}${review.editedAt ? " · edited" : ""}`;

  const shareLinkOnly = () =>
    shareReviewLink(
      {
        reviewId: review.id,
        authorName: review.authorName,
        dishName: entry.dishName,
        venueName: entry.venueName,
      },
      "ReviewDetailScreen",
    );
  // Your own review shares as a picture card (Strava style); someone else's review as a link,
  // so nobody's photo lands on a stranger's Story. Builds without the picture modules share links.
  const shareReview = () => {
    if (isOwn && canShareCardImage()) setShareStudioOpen(true);
    else void shareLinkOnly();
  };

  const menuButton =
    isOwn && !ownReviewEditor.enabled ? null : (
      <IconButton
        variant="ghost"
        accessibilityLabel={isOwn ? "Manage your review" : "More options"}
        accessibilityHint={
          isOwn ? "Edit or delete this review" : "Report this review or block its author"
        }
        onPress={openMenu}
        icon={<AppSymbol name="rowActions" color={palette.textSecondary} size={20} />}
      />
    );
  // Share sits in the top bar, next to the menu (a hidden or removed review is not shared).
  const shareButton = review.moderationState ? null : (
    <IconButton
      variant="ghost"
      accessibilityLabel="Share this review"
      onPress={shareReview}
      icon={<AppSymbol name="share" color={palette.textSecondary} size={20} />}
    />
  );
  const headerActions =
    shareButton || menuButton ? (
      <View style={{ alignItems: "center", flexDirection: "row" }}>
        {shareButton}
        {menuButton}
      </View>
    ) : undefined;

  return (
    <Screen title="Review" headerRight={headerActions}>
      <View style={{ gap: spacing[4] }}>
        {review.moderationState ? (
          <ReviewModerationNotice
            state={review.moderationState}
            reviewId={review.id}
            dishName={entry.dishName}
          />
        ) : null}

        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          <Pressable
            accessibilityRole={review.authorId && !isOwn ? "button" : undefined}
            accessibilityLabel={`${review.authorName}${review.authorId && !isOwn ? ", open profile" : ""}`}
            disabled={!review.authorId || isOwn}
            onPress={() =>
              review.authorId
                ? navigation.navigate("UserProfile", {
                    authorId: review.authorId,
                    authorName: review.authorName,
                    authorAvatarUrl: review.authorAvatarUrl,
                  })
                : undefined
            }
            style={{
              alignItems: "center",
              flexDirection: "row",
              flex: 1,
              gap: spacing[2],
              minHeight: 44,
            }}
          >
            <Avatar uri={review.authorAvatarUrl} name={review.authorName} size={40} />
            <View style={{ flexShrink: 1 }}>
              <AppText variant="bodySmallBold">{review.authorName}</AppText>
              <AppText variant="micro" tone="muted">
                {dateLabel}
              </AppText>
            </View>
          </Pressable>
          {!isOwn && peopleLinksEnabled() ? (
            <PersonFollowPill
              userId={review.authorId}
              name={review.authorName}
              avatarUrl={review.authorAvatarUrl}
            />
          ) : null}
        </View>

        {portfolioLabel ? (
          <View style={{ alignItems: "flex-start" }}>
            <PortfolioLabel
              label={portfolioLabel}
              authorName={review.authorName}
              onPress={
                review.authorId
                  ? () =>
                      navigation.navigate("UserProfile", {
                        authorId: review.authorId,
                        authorName: review.authorName,
                      })
                  : undefined
              }
            />
          </View>
        ) : null}

        {photos.length > 0 ? (
          <ReviewPhotoHero
            photos={photos}
            onOpen={setViewerIndex}
            onPhotoError={handlePhotoError}
          />
        ) : null}

        {/* The stars (read-only, 14pt) and, on someone else's review, the like. */}
        <ReviewReaderActions
          key={review.id}
          review={review}
          isOwn={isOwn}
          rating={review.rating > 0 ? review.rating : undefined}
          returnRoute={returnRoute}
          onRemoved={refreshSafety}
        />

        <View style={{ gap: spacing[1] }}>
          <AppText variant="h3" accessibilityRole="header">
            {entry.dishName}
          </AppText>
          {entry.venueId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${entry.venueName || "the stall"}`}
              onPress={() => navigation.navigate("StallDetail", { id: entry.venueId })}
              style={{
                alignItems: "center",
                alignSelf: "flex-start",
                flexDirection: "row",
                gap: spacing[1],
                minHeight: 44,
              }}
            >
              <AppText
                variant="bodySmall"
                tone="secondary"
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {entry.venueName}
              </AppText>
              <AppSymbol name="chevronRight" color={palette.textMuted} size={14} />
            </Pressable>
          ) : entry.venueName ? (
            <AppText variant="bodySmall" tone="secondary">
              {entry.venueName}
            </AppText>
          ) : null}
        </View>

        {review.text.trim() ? <AppText variant="body">{review.text}</AppText> : null}

        {review.tags.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
            {review.tags.map((tag) => (
              <View
                key={tag}
                style={{
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.sm,
                  paddingHorizontal: spacing[2],
                  paddingVertical: 4,
                }}
              >
                <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                  {tag}
                </AppText>
              </View>
            ))}
          </View>
        ) : null}

        {review.merchantReply?.text ? (
          <View
            accessible
            accessibilityLabel={`Reply from the stall: ${review.merchantReply.text}`}
            style={{
              backgroundColor: palette.bgSoft,
              borderRadius: radii.md,
              gap: spacing[1],
              padding: spacing[3],
            }}
          >
            <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
              Reply from {entry.venueName}
            </AppText>
            <AppText variant="bodySmall">{review.merchantReply.text}</AppText>
          </View>
        ) : null}

        <Button
          label="View dish"
          onPress={() =>
            navigation.navigate("DishDetail", { dishId: entry.dishId, source: "review_detail" })
          }
        />
        {isOwn ? null : (
          <Button
            label="I had this too"
            variant="secondary"
            onPress={() => {
              if (
                !requireAccount("Sign in to review this dish.", {
                  name: "ReviewStack",
                  params: {
                    screen: "ReviewMain",
                    params: { dishId: entry.dishId, venueId: entry.venueId || undefined },
                  },
                })
              ) {
                return;
              }
              navigation.navigate("ReviewStack", {
                screen: "ReviewMain",
                params: { dishId: entry.dishId, venueId: entry.venueId || undefined },
              });
            }}
          />
        )}
      </View>
      {viewerIndex !== null && photos.length > 0 ? (
        <ReviewPhotoViewer
          photos={photos}
          initialIndex={viewerIndex}
          onPhotoError={handlePhotoError}
          label={`${entry.dishName} review`}
          onClose={() => setViewerIndex(null)}
        />
      ) : null}
      {ownReviewEditor.dialog}
      {isOwn ? (
        <ReviewShareStudioModal
          visible={shareStudioOpen}
          source="review_page"
          link={webShareUrl("review", review.id)}
          card={{
            reviewId: review.id,
            dishName: entry.dishName,
            venueName: entry.venueName,
            rating: review.rating,
            text: review.text,
            tags: review.tags,
            photoUrl: review.photos[0],
            authorName: review.authorName,
            createdAt: review.createdAt,
          }}
          onClose={() => setShareStudioOpen(false)}
        />
      ) : null}
    </Screen>
  );
}
