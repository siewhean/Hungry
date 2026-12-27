import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { DishReviewCard } from "@/components/dish/DishReviewCard";
import { useReviewPortfolioLabels } from "@/features/foodPortfolio/useReviewPortfolioLabels";
import { DishReviewSummary } from "@/components/dish/DishReviewSummary";
import { AppText, Button, EmptyState, FeedErrorBoundary, Screen } from "@/components/ui";
import {
  buildReviewSummary,
  filterReviews,
  isWrittenReview,
  sortReviews,
  type ReviewSort,
} from "@/features/detail/dishReviewSummary";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { useDishReviewActions } from "@/features/detail/useDishReviewActions";
import { isOwnReview } from "@/features/review/reviewEdit";
import { getReviewWriteCount } from "@/features/review/reviewWrites";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail, Review } from "@/types/domain";

type Props = NativeStackScreenProps<RootStackParamList, "DishReviews">;

/** Reviews per read; the next page is asked for with "Show more reviews". */
const PAGE_SIZE = 50;

/**
 * Every written review of one dish, a page at a time: the score and histogram on top, sort and
 * "With photos" chips under them. The dish page shows three reviews and sends everything else
 * here, so it never grows into an endless scroll.
 */
export function DishReviewsScreen({ navigation, route }: Props) {
  const { palette, spacing } = useHungryTheme();
  const dishId = route.params?.dishId ?? "";
  const profile = useProfileStore((state) => state.profile);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const requireAccount = useRequireAccount();
  const showToast = useUIStore((state) => state.showToast);
  const [dish, setDish] = useState<DishDetail>();
  const [dishFailed, setDishFailed] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [sort, setSort] = useState<ReviewSort>("newest");
  const [withPhotos, setWithPhotos] = useState(false);
  // Bumped when the diner edits or deletes their own review: the score and total change.
  const [dishReloadKey, setDishReloadKey] = useState(0);
  const actions = useDishReviewActions({
    dishId,
    navigation,
    setReviews,
    onOwnReviewChanged: () => setDishReloadKey((key) => key + 1),
  });

  // Back from the composer with a new review: read the list, the score and the total again.
  const reviewWritesSeen = useRef(getReviewWriteCount());
  useFocusEffect(
    useCallback(() => {
      const writes = getReviewWriteCount();
      if (writes === reviewWritesSeen.current) return;
      reviewWritesSeen.current = writes;
      setReloadKey((key) => key + 1);
      setDishReloadKey((key) => key + 1);
    }, []),
  );

  // The dish carries the score and total; a failed dish read still leaves the reviews.
  useEffect(() => {
    let active = true;
    if (!dishId) return () => undefined;
    setDishFailed(false);
    void getHungryService()
      .discovery.getDish(dishId)
      .then((next) => {
        if (active) setDish(next);
      })
      .catch((error) => {
        reportError(error, { screen: "DishReviews", action: "load_dish", dishId });
        if (active) setDishFailed(true);
      });
    return () => {
      active = false;
    };
  }, [dishId, dishReloadKey]);

  useEffect(() => {
    let active = true;
    if (!dishId) return () => undefined;
    setStatus("loading");
    getHungryService()
      .reviews.listRecentReviewsPage({ dishIds: [dishId], limit: PAGE_SIZE })
      .then((page) => {
        if (!active) return;
        setReviews(page.entries.map((entry) => entry.review));
        setHasMore(page.hasMore);
        nextCursorRef.current = page.nextCursor;
        setStatus("ready");
      })
      .catch((error) => {
        reportError(error, { screen: "DishReviews", action: "load_reviews", dishId });
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [dishId, reloadKey]);

  const nextCursorRef = useRef<{ before: string; beforeId: string } | undefined>(undefined);

  const loadMore = () => {
    const cursor = nextCursorRef.current;
    const last = reviews[reviews.length - 1];
    const before = cursor?.before ?? last?.createdAt;
    const beforeId = cursor?.beforeId ?? last?.id;
    if (!before || isLoadingMore) return;
    setIsLoadingMore(true);
    getHungryService()
      .reviews.listRecentReviewsPage({
        dishIds: [dishId],
        limit: PAGE_SIZE,
        // Both cursor parts: reviews sharing the boundary timestamp are not skipped.
        before,
        beforeId,
      })
      .then((page) => {
        setReviews((current) => {
          const known = new Set(current.map((review) => review.id));
          return [
            ...current,
            ...page.entries.map((entry) => entry.review).filter((review) => !known.has(review.id)),
          ];
        });
        setHasMore(page.hasMore);
        nextCursorRef.current = page.nextCursor;
      })
      .catch((error) => {
        reportError(error, { screen: "DishReviews", action: "load_more_reviews", dishId });
        showToast({ message: "Couldn't load more reviews. Try again.", tone: "error" });
      })
      .finally(() => setIsLoadingMore(false));
  };

  // The server's pages also hold quick star ratings; paging still follows the raw rows.
  const written = useMemo(() => reviews.filter(isWrittenReview), [reviews]);
  const summary = useMemo(() => buildReviewSummary(written), [written]);
  const portfolioLabels = useReviewPortfolioLabels(written.map((review) => review.id));
  const shown = useMemo(
    () => sortReviews(filterReviews(written, { withPhotos }), sort),
    [written, sort, withPhotos],
  );
  // As on the dish page: the composer exists only where both allow it.
  const canWriteReview =
    Boolean(dishId) && FEATURE_FLAGS.reviewCreationEnabled && !FEATURE_FLAGS.release01CoreOnly;
  const viewerId = isAuthenticated ? profile.id : undefined;

  return (
    <FeedErrorBoundary
      title="Reviews unavailable"
      body="Couldn't load these reviews — try again."
      onRetry={() => {
        // Drop what could not be drawn, or the page would fail again before the new read lands.
        setReviews([]);
        setStatus("loading");
        setReloadKey((key) => key + 1);
      }}
    >
      <Screen title={dish ? `Reviews · ${dish.name}` : "Reviews"}>
        <View style={{ gap: spacing[3] }} testID="dish-reviews-screen">
          {status === "loading" ? (
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: spacing[2],
                paddingVertical: spacing[4],
              }}
            >
              <ActivityIndicator color={palette.orangeControl} />
              <AppText variant="bodySmall" tone="secondary">
                Loading reviews...
              </AppText>
            </View>
          ) : status === "error" ? (
            <View style={{ gap: spacing[2] }}>
              <AppText variant="bodySmall" tone="secondary">
                Couldn&apos;t load reviews for this dish.
              </AppText>
              <Button
                label="Retry"
                variant="secondary"
                onPress={() => setReloadKey((key) => key + 1)}
              />
            </View>
          ) : written.length === 0 && !hasMore ? (
            <EmptyState
              title="No written reviews yet"
              body="Ratings without words are counted on the dish page."
              ctaLabel={canWriteReview ? "Write a review" : undefined}
              onPress={
                canWriteReview
                  ? () => {
                      if (
                        !requireAccount("Sign in to review this dish.", {
                          name: "ReviewStack",
                          params: { screen: "ReviewMain", params: { dishId } },
                        })
                      ) {
                        return;
                      }
                      navigation.navigate("ReviewStack", {
                        screen: "ReviewMain",
                        params: { dishId },
                      });
                    }
                  : undefined
              }
            />
          ) : (
            <>
              <DishReviewSummary
                rating={dish?.rating ?? 0}
                ratingCount={dish?.reviewCount ?? 0}
                summary={summary}
                hasMore={hasMore}
                sort={sort}
                onSort={(next) => {
                  setSort(next);
                  trackAnalyticsEvent("dish_reviews_sorted", { dish_id: dishId, sort: next });
                }}
                withPhotos={withPhotos}
                onToggleWithPhotos={() => setWithPhotos((current) => !current)}
                // Older reviews may have photos even when none of the loaded ones do.
                anyPhotos={hasMore || written.some((review) => (review.photos?.length ?? 0) > 0)}
                showTools
              />
              {hasMore && (sort !== "newest" || withPhotos) ? (
                <AppText variant="bodySmall" tone="secondary">
                  {`From the newest ${reviews.length} reviews. Show more to add older ones.`}
                </AppText>
              ) : null}
              {dishFailed && !dish ? (
                <View style={{ alignItems: "flex-start", gap: spacing[2] }}>
                  <AppText variant="bodySmall" tone="secondary">
                    Couldn&apos;t load the score for this dish.
                  </AppText>
                  <Button
                    label="Load the score"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => setDishReloadKey((key) => key + 1)}
                  />
                </View>
              ) : null}
              {canWriteReview ? (
                <Button
                  label="Write a review"
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    const params = { dishId, ...(dish?.venueId ? { venueId: dish.venueId } : {}) };
                    if (
                      !requireAccount("Sign in to write a review.", {
                        name: "ReviewStack",
                        params: { screen: "ReviewMain", params },
                      })
                    ) {
                      return;
                    }
                    navigation.navigate("ReviewStack", {
                      screen: "ReviewMain",
                      params,
                    });
                  }}
                />
              ) : null}
              {shown.length === 0 ? (
                <AppText variant="bodySmall" tone="secondary">
                  {!hasMore
                    ? "No reviews with photos yet."
                    : withPhotos
                      ? "None of these reviews have photos."
                      : "The newest ratings have no words. Show more to see older reviews."}
                </AppText>
              ) : (
                shown.map((review) => (
                  <DishReviewCard
                    key={review.id}
                    review={review}
                    dishName={dish?.name ?? "This dish"}
                    isOwn={isOwnReview(review, viewerId)}
                    portfolioLabel={portfolioLabels.get(review.id) ?? null}
                    returnRoute={actions.returnRoute}
                    onOpenAuthor={actions.openAuthor}
                    onUpdated={(patch) => actions.updateReview(review.id, patch)}
                    onDeleted={() => actions.deleteReview(review.id)}
                    onRemoved={() => actions.removeReview(review.id)}
                    readOnly={FEATURE_FLAGS.release01CoreOnly}
                  />
                ))
              )}
              {hasMore ? (
                <Button
                  label="Show more reviews"
                  variant="secondary"
                  loading={isLoadingMore}
                  onPress={loadMore}
                />
              ) : null}
            </>
          )}
        </View>
      </Screen>
    </FeedErrorBoundary>
  );
}
