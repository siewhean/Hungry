import { getHungryService } from "@/lib/services/serviceProvider";
import { shareInFlight } from "@/lib/services/supabase/shareInFlight";
import type { RecentReviewFeedPage } from "@/lib/services/types";
import { peekCachedRead, readCacheKey, rememberCachedRead } from "@/store/useReadCacheStore";

/** Reviews tab: the newest page, as the screen asks for it on first open. */
export const REVIEW_FEED_PAGE_SIZE = 50;
/** Only the top of the page is kept on the phone: enough to fill the first screens. */
export const REVIEW_FEED_REMEMBERED_ENTRIES = 24;

export function reviewFeedCacheKey(viewerId: string | null | undefined): string {
  return readCacheKey(viewerId, "reviews-feed");
}

/** What the tab shows before the server answers: the last first page this account saw. */
export function readRememberedReviewFeed(
  viewerId: string | null | undefined,
): RecentReviewFeedPage | undefined {
  const remembered = peekCachedRead<RecentReviewFeedPage>(reviewFeedCacheKey(viewerId));
  const entries = remembered?.value?.entries;
  if (!Array.isArray(entries) || entries.length === 0) return undefined;
  const kept = entries.slice(0, REVIEW_FEED_REMEMBERED_ENTRIES);
  const last = kept[kept.length - 1];
  return {
    entries: kept,
    hasMore: remembered?.value?.hasMore === true,
    nextCursor: last ? { before: last.review.createdAt, beforeId: last.review.id } : undefined,
  };
}

export function rememberReviewFeed(
  viewerId: string | null | undefined,
  page: RecentReviewFeedPage,
): void {
  if (page.entries.length === 0) return;
  rememberCachedRead(reviewFeedCacheKey(viewerId), {
    entries: page.entries.slice(0, REVIEW_FEED_REMEMBERED_ENTRIES),
    // Entries cut off here still exist on the server, so older reviews may follow the kept ones.
    hasMore: page.hasMore || page.entries.length > REVIEW_FEED_REMEMBERED_ENTRIES,
  } satisfies Pick<RecentReviewFeedPage, "entries" | "hasMore">);
}

/**
 * The newest page of reviews. Splash starts it and the tab joins it, so a diner who opens the tab
 * seconds after launch does not send the request twice. A good answer is remembered for next time.
 */
export function loadReviewFeedFirstPage(
  viewerId: string | null | undefined,
): Promise<RecentReviewFeedPage> {
  const service = getHungryService();
  return shareInFlight(service, `reviews-feed:${viewerId ?? "guest"}`, async () => {
    const page = await service.reviews.listRecentReviewsPage({ limit: REVIEW_FEED_PAGE_SIZE });
    rememberReviewFeed(viewerId, page);
    return page;
  });
}

/** Called while the splash shows. Never throws: the tab owns the error and the retry. */
export async function warmReviewFeed(viewerId: string | null | undefined): Promise<void> {
  await loadReviewFeedFirstPage(viewerId).catch(() => undefined);
}
