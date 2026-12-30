import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { ActivityIndicator, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { DishReviewCard } from "@/components/dish/DishReviewCard";
import { useReviewPortfolioLabels } from "@/features/foodPortfolio/useReviewPortfolioLabels";
import { DishReviewSummary, PeopleMention } from "@/components/dish/DishReviewSummary";
import { DishRatingBars } from "@/components/dish/DishRatingBars";
import { PostIconButton } from "@/components/review/PostIconButton";
import { AppText, Button, Chip, EmptyState, FeedErrorBoundary, Screen } from "@/components/ui";
import {
  buildReviewSummary,
  filterReviews,
  isWrittenReview,
  MIN_RATINGS_FOR_BARS,
  REVIEW_SORT_OPTIONS,
  sortReviews,
  type ReviewSort,
} from "@/features/detail/dishReviewSummary";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { useDishReviewActions } from "@/features/detail/useDishReviewActions";
import { dishRatingSummary } from "@/features/review/dishRatingSummary";
import { useReviewBrowse } from "@/features/review/useReviewBrowse";
import { isOwnReview } from "@/features/review/reviewEdit";
import { getReviewWriteCount } from "@/features/review/reviewWrites";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { DishRatingBars as RatingBars, RecentReviewFeedEntry } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail, Review } from "@/types/domain";

type Props = NativeStackScreenProps<RootStackParamList, "DishReviews">;

/** Reviews per read; the next page is asked for with "Show more reviews". */
const PAGE_SIZE = 50;

const toBrowseItem = (entry: RecentReviewFeedEntry) => ({ review: entry.review });

/**
 * Every written review of one dish, a page at a time: the score beside a bar for each star, then
 * Newest, Most helpful and With photos. A tap on a bar reads the reviews with that many stars. The dish page shows three reviews and sends everything else
 * here, so it never grows into an endless scroll.
 */
export function DishReviewsScreen({ navigation, route }: Props) {
  const { palette, spacing } = useHungryTheme();
  const dishId = route.params?.dishId ?? "";
  const profile = useProfileStore((state) => state.profile);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const requireAccount = useRequireAccount();
  const showToast = useUIStore((state) => state.showToast);
  const [serverBars, setServerBars] = useState<RatingBars>();
  const [star, setStar] = useState<number | null>(null);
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
  // Newest first is this screen's own list; any other order or filter is asked of the server,
  // over every review of the dish.
  const isPlain = sort === "newest" && !withPhotos && !star;
  const browse = useReviewBrowse(
    isPlain || !dishId
      ? undefined
      : {
          dishId,
          sort: sort === "helpful" ? "liked" : "newest",
          stars: star ?? undefined,
          withPhotos,
          writtenOnly: true,
        },
    toBrowseItem,
    "DishReviews",
  );
  const { patch: patchBrowse } = browse;
  const changeReviews = useCallback<Dispatch<SetStateAction<Review[]>>>(
    (update) => {
      setReviews(update);
      if (typeof update !== "function") return;
      patchBrowse((items) =>
        update(items.map((item) => item.review)).map((review) => ({ review })),
      );
    },
    [patchBrowse],
  );
  const reloadDish = useCallback(() => setDishReloadKey((key) => key + 1), []);
  const actions = useDishReviewActions({
    dishId,
    navigation,
    setReviews: changeReviews,
    onOwnReviewChanged: reloadDish,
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
    // The bars are an extra: without them the score stands alone.
    void getHungryService()
      .reviews.getDishRatingBars(dishId)
      .then((next) => {
        if (active) setServerBars(next);
      })
      .catch((error) => {
        reportError(error, { screen: "DishReviews", action: "load_rating_bars", dishId });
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
  const shown = useMemo(() => {
    const browsed = browse.items?.map((item) => item.review);
    // The server's order and filters stand. While its answer is on the way, and on a backend that
    // cannot sort, the loaded reviews are sorted here.
    if (browsed && browse.complete) return browsed;
    return sortReviews(
      filterReviews((browsed ?? written).filter(isWrittenReview), { withPhotos, stars: star }),
      sort,
    );
  }, [browse.complete, browse.items, sort, star, withPhotos, written]);
  const listHasMore = isPlain ? hasMore : browse.items ? browse.hasMore : false;
  // Said only when the order or the filter does not cover every review.
  const reach =
    browse.items && !browse.complete && browse.hasMore ? browse.items.length : undefined;
  const ratingSummary = dishRatingSummary(dish?.rating, dish?.reviewCount ?? 0);
  // An older backend has no bars: with every rating loaded they can be counted here.
  const bars = serverBars ?? (hasMore ? undefined : buildReviewSummary(reviews).counts);
  const barTotal = bars?.reduce((sum, count) => sum + count, 0) ?? 0;
  const showBars = barTotal >= MIN_RATINGS_FOR_BARS;
  const anyPhotos = hasMore || written.some((review) => (review.photos?.length ?? 0) > 0);
  // As on the dish page: the composer exists only where both allow it.
  const canWriteReview =
    Boolean(dishId) && FEATURE_FLAGS.reviewCreationEnabled && !FEATURE_FLAGS.release01CoreOnly;
  const viewerId = isAuthenticated ? profile.id : undefined;
  const writeReview = () => {
    const params = { dishId, ...(dish?.venueId ? { venueId: dish.venueId } : {}) };
    const destination = { screen: "ReviewMain" as const, params };
    if (
      !requireAccount("Sign in to write a review.", { name: "ReviewStack", params: destination })
    ) {
      return;
    }
    navigation.navigate("ReviewStack", destination);
  };
  const loadMoreShown = () => {
    if (isPlain) {
      loadMore();
      return;
    }
    if (isLoadingMore) return;
    setIsLoadingMore(true);
    void browse
      .loadMore()
      .catch((error: unknown) => {
        reportError(error, { screen: "DishReviews", action: "load_more_reviews", dishId });
        showToast({ message: "Couldn't load more reviews. Try again.", tone: "error" });
      })
      .finally(() => setIsLoadingMore(false));
  };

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
      <Screen
        title="Reviews"
        headerGap={spacing[2]}
        headerRight={
          canWriteReview ? (
            <PostIconButton accessibilityLabel="Write a review" onPress={writeReview} />
          ) : undefined
        }
      >
        <View style={{ gap: spacing[3] }} testID="dish-reviews-screen">
          {dish ? (
            <View>
              <AppText variant="bodyBold">{dish.name}</AppText>
              {dish.venueName ? (
                <AppText variant="bodySmall" tone="secondary">
                  {dish.venueName}
                </AppText>
              ) : null}
            </View>
          ) : null}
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
              onPress={canWriteReview ? writeReview : undefined}
            />
          ) : (
            <>
              {showBars ? (
                <DishRatingBars
                  average={ratingSummary.average ?? dish?.rating}
                  ratingCount={Math.max(dish?.reviewCount ?? 0, barTotal)}
                  bars={bars}
                  selectedStar={star}
                  onSelectStar={(next) => {
                    setStar(next);
                    if (next) {
                      trackAnalyticsEvent("dish_reviews_sorted", {
                        dish_id: dishId,
                        sort: `stars_${next}`,
                      });
                    }
                  }}
                />
              ) : (
                <DishReviewSummary
                  rating={dish?.rating ?? 0}
                  ratingCount={dish?.reviewCount ?? 0}
                  summary={summary}
                  hasMore={hasMore}
                  showBreakdown={false}
                />
              )}
              <PeopleMention mentioned={summary.mentioned} />
              {written.length > 1 || !isPlain ? (
                <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
                  {star ? (
                    <Chip
                      label={`${star} ${star === 1 ? "star" : "stars"}`}
                      accessibilityLabel={`Only ${star} star reviews`}
                      accessibilityHint="Shows every review"
                      selected
                      removable
                      onPress={() => setStar(null)}
                    />
                  ) : null}
                  {REVIEW_SORT_OPTIONS.map((option) => (
                    <Chip
                      key={option.id}
                      label={option.label}
                      accessibilityLabel={`Sort by ${option.label.toLowerCase()}`}
                      selected={sort === option.id}
                      onPress={() => {
                        setSort(option.id);
                        trackAnalyticsEvent("dish_reviews_sorted", {
                          dish_id: dishId,
                          sort: option.id,
                        });
                      }}
                    />
                  ))}
                  {anyPhotos || withPhotos ? (
                    <Chip
                      label="With photos"
                      accessibilityLabel="Only reviews with photos"
                      selected={withPhotos}
                      onPress={() => setWithPhotos((current) => !current)}
                    />
                  ) : null}
                </View>
              ) : null}
              {browse.status === "failed" ? (
                <AppText variant="bodySmall" tone="secondary">
                  Couldn&apos;t look through every review. These are from the ones loaded.
                </AppText>
              ) : reach !== undefined ? (
                <AppText variant="bodySmall" tone="secondary">
                  {`From the newest ${reach} reviews. Show more to add older ones.`}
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
              {shown.length === 0 ? (
                <AppText variant="bodySmall" tone="secondary">
                  {browse.status === "loading"
                    ? "Loading reviews..."
                    : withPhotos
                      ? listHasMore
                        ? "None of these reviews have photos."
                        : "No reviews with photos yet."
                      : star
                        ? `Nobody has written about a ${star} star rating yet.`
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
              {listHasMore ? (
                <Button
                  label="Show more reviews"
                  variant="secondary"
                  loading={isLoadingMore}
                  onPress={loadMoreShown}
                />
              ) : null}
            </>
          )}
        </View>
      </Screen>
    </FeedErrorBoundary>
  );
}
