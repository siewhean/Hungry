import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { AppText, Button, EmptyState, PressableScale } from "@/components/ui";
import { findPublicProfileByHandle, type PublicHandleProfile } from "@/lib/services/profileHandle";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { RecentReviewFeedPage } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";

const PAGE_SIZE = 24;

type SupplementalResult = {
  query: string;
  segment: "reviews" | "people";
  reviews?: RecentReviewFeedPage;
  person?: PublicHandleProfile | null;
  failed?: boolean;
};

export function SearchSupplementalResults({
  segment,
  query,
  onOpenReview,
  onOpenPerson,
  onSuccessfulQuery,
}: {
  segment: "reviews" | "people";
  query: string;
  onOpenReview: (reviewId: string) => void;
  onOpenPerson: (person: PublicHandleProfile) => void;
  onSuccessfulQuery: (query: string) => void;
}) {
  const { palette, spacing } = useHungryTheme();
  const [result, setResult] = useState<SupplementalResult>();
  const [loadingMore, setLoadingMore] = useState(false);
  // The query a "Load more" failed for: a new query starts with a plain button, not Retry.
  const [appendFailedFor, setAppendFailedFor] = useState<string | null>(null);
  const appendFailed = appendFailedFor === `${segment}:${query}`;
  const [retry, setRetry] = useState(0);
  const current = result?.query === query && result.segment === segment ? result : undefined;
  const person = current?.person;
  const hasResult = Boolean(person || current?.reviews?.entries.length);
  useEffect(() => {
    if (hasResult && query) onSuccessfulQuery(query);
  }, [hasResult, onSuccessfulQuery, query]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const service = getHungryService().reviews;
      const read =
        segment === "people"
          ? findPublicProfileByHandle(query).then((person) => ({ person }))
          : (query.length >= 2
              ? service.searchReviewsPage({ query, limit: PAGE_SIZE, withPhotos: false })
              : query
                ? Promise.resolve({ entries: [], hasMore: false })
                : service.listRecentReviewsPage({ limit: PAGE_SIZE, withPhotos: false })
            ).then((reviews) => ({ reviews }));
      void read
        .then((page) => {
          if (active) setResult({ ...page, query, segment });
        })
        .catch((error) => {
          reportError(error, { surface: "search", segment });
          if (active) setResult({ query, segment, failed: true });
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, retry, segment]);

  const loadMore = async () => {
    const cursor = current?.reviews?.nextCursor;
    if (loadingMore || !cursor || !current) return;
    setLoadingMore(true);
    setAppendFailedFor(null);
    try {
      const service = getHungryService().reviews;
      const page = query
        ? await service.searchReviewsPage({ query, limit: PAGE_SIZE, withPhotos: false, ...cursor })
        : await service.listRecentReviewsPage({ limit: PAGE_SIZE, withPhotos: false, ...cursor });
      setResult((value) => {
        if (value !== current || !value.reviews) return value;
        const ids = new Set(value.reviews.entries.map((entry) => entry.review.id));
        return {
          ...value,
          reviews: {
            ...page,
            entries: [
              ...value.reviews.entries,
              ...page.entries.filter((entry) => !ids.has(entry.review.id)),
            ],
          },
        };
      });
    } catch (error) {
      reportError(error, { surface: "search", action: "load_more_reviews" });
      setAppendFailedFor(`${segment}:${query}`);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <ScrollView
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: spacing[3], padding: spacing[4] }}
    >
      {!current ? (
        <ActivityIndicator accessibilityLabel="Finding matches" color={palette.orange} />
      ) : current.failed ? (
        <EmptyState
          kind="error"
          title="Search unavailable"
          ctaLabel="Retry"
          onPress={() => {
            setResult(undefined);
            setRetry((count) => count + 1);
          }}
        />
      ) : person ? (
        <PressableScale
          accessibilityRole="button"
          onPress={() => onOpenPerson(person)}
          style={{ gap: spacing[1], paddingVertical: spacing[3] }}
        >
          <AppText variant="bodyBold">{person.displayName}</AppText>
          <AppText tone="secondary">@{person.handle}</AppText>
        </PressableScale>
      ) : current.reviews?.entries.length ? (
        <>
          {current.reviews.entries.map(({ review, dishName, venueName }) => (
            <PressableScale
              key={review.id}
              accessibilityRole="button"
              onPress={() => onOpenReview(review.id)}
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderWidth: 1,
                gap: spacing[2],
                padding: spacing[3],
              }}
            >
              <AppText variant="bodyBold">{dishName}</AppText>
              <AppText variant="micro" tone="secondary">
                {venueName} · {review.authorName}
              </AppText>
              {review.rating > 0 ? (
                <AppText variant="micro" tone="secondary">
                  {review.rating} out of 5 stars
                </AppText>
              ) : null}
              {review.text ? <AppText numberOfLines={3}>{review.text}</AppText> : null}
            </PressableScale>
          ))}
          {current.reviews.hasMore && current.reviews.nextCursor ? (
            <View style={{ alignItems: "center" }}>
              <Button
                disabled={loadingMore}
                label={
                  loadingMore ? "Loading reviews" : appendFailed ? "Retry" : "Load more reviews"
                }
                variant="secondary"
                onPress={() => void loadMore()}
              />
            </View>
          ) : null}
        </>
      ) : (
        <EmptyState
          kind="search"
          title={segment === "people" ? "No public profile with that handle" : "No reviews found"}
        />
      )}
    </ScrollView>
  );
}
