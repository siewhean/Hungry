import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { RecentReviewFeedEntry, SortedReviewsOptions } from "@/lib/services/types";
import type { Review } from "@/types/domain";

const PAGE_SIZE = 30;
/** A backend that cannot sort sends the newest reviews; more of them make a better sort here. */
const UNSORTED_PAGE_SIZE = 100;

/** What a list shows for one review: the feed's card data, or the review alone. */
type BrowseItem = { review: Review };

export type ReviewBrowse<T extends BrowseItem> = {
  /** Undefined until the first answer; the last answer for this view after that. */
  items: T[] | undefined;
  status: "idle" | "loading" | "ready" | "failed";
  /** The server looked through every review. False: only through the newest ones. */
  complete: boolean;
  hasMore: boolean;
  loadMore: () => Promise<void>;
  /** Reads the view again from the top; rejects nothing, resolves false when it failed. */
  refresh: () => Promise<boolean>;
  /** Changes what is on screen (a like, an edit, a deletion) without a read. */
  patch: (change: (items: T[]) => T[]) => void;
};

type Loaded<T> = {
  key: string;
  items: T[];
  complete: boolean;
  hasMore: boolean;
  nextOffset: number;
};

/**
 * Reviews in a sort, a filter or a scope the newest-first feed cannot answer: most liked, nearest,
 * one food or place over every review, or only people you follow. `view` undefined reads nothing.
 * One view is kept at a time, and an answer for a view that has been left is dropped.
 */
export function useReviewBrowse<T extends BrowseItem>(
  view: SortedReviewsOptions | undefined,
  toItem: (entry: RecentReviewFeedEntry) => T,
  /** Named in error reports. */
  screen: string,
): ReviewBrowse<T> {
  const key = view ? JSON.stringify(view) : null;
  // The view follows its key, so a new object with the same values reads nothing again.
  const stableView = useMemo(
    () => (key ? (JSON.parse(key) as SortedReviewsOptions) : undefined),
    [key],
  );
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const loadId = useRef(0);
  const loadingMore = useRef(false);

  const refresh = useCallback(async (): Promise<boolean> => {
    if (!stableView || !key) return true;
    const id = ++loadId.current;
    loadingMore.current = false;
    try {
      const reviews = getHungryService().reviews;
      let page = await reviews.listSortedReviewsPage({ ...stableView, limit: PAGE_SIZE });
      const sorts = (stableView.sort ?? "newest") !== "newest";
      if (!page.complete && page.hasMore && sorts) {
        page = await reviews.listSortedReviewsPage({ ...stableView, limit: UNSORTED_PAGE_SIZE });
      }
      if (id !== loadId.current) return true;
      setLoaded({
        key,
        items: page.entries.map(toItem),
        complete: page.complete,
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
      });
      setFailedKey(null);
      return true;
    } catch (error) {
      if (id !== loadId.current) return true;
      reportError(error, { screen, action: "load_sorted_reviews" });
      setFailedKey(key);
      return false;
    }
  }, [key, screen, stableView, toItem]);

  useEffect(() => {
    void refresh();
    return () => {
      loadId.current += 1;
    };
  }, [refresh]);

  const current = loaded && loaded.key === key ? loaded : null;
  const nextOffset = current?.hasMore ? current.nextOffset : undefined;

  const loadMore = useCallback(async () => {
    if (!stableView || nextOffset === undefined || loadingMore.current) return;
    loadingMore.current = true;
    const id = loadId.current;
    try {
      const page = await getHungryService().reviews.listSortedReviewsPage({
        ...stableView,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      if (id !== loadId.current) return;
      setLoaded((latest) => {
        if (!latest || latest.key !== key) return latest;
        // Likes move while someone scrolls, so a review can come back on a later page.
        const known = new Set(latest.items.map((item) => item.review.id));
        const fresh = page.entries.filter((entry) => !known.has(entry.review.id)).map(toItem);
        return {
          ...latest,
          items: [...latest.items, ...fresh],
          hasMore: page.hasMore,
          nextOffset: page.nextOffset,
        };
      });
    } finally {
      if (id === loadId.current) loadingMore.current = false;
    }
  }, [key, nextOffset, stableView, toItem]);

  const patch = useCallback((change: (items: T[]) => T[]) => {
    setLoaded((latest) => (latest ? { ...latest, items: change(latest.items) } : latest));
  }, []);

  return {
    items: current?.items,
    status: !key ? "idle" : current ? "ready" : failedKey === key ? "failed" : "loading",
    complete: current?.complete ?? false,
    hasMore: current?.hasMore ?? false,
    loadMore,
    refresh,
    patch,
  };
}
