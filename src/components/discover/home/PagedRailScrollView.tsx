import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  ScrollViewProps,
} from "react-native";

import { RailScrollView } from "@/components/ui";
import { isNearRailEnd, nextRailCount, RAIL_PAGE_SIZE } from "@/features/discover/railPaging";

/**
 * A sideways row that opens on `initialCount` unique cards and reveals more as the diner nears
 * the end. `resetKey` puts it back on its first cards only when `resetKey` actually changes
 * (a chip, area, or session refresh changed), never when `initialCount` or `items.length` grows.
 * Once every loaded card is on show and `hasMore` is true, nearing the end calls `onReachEnd`,
 * and when new unique items arrive asynchronously they are revealed automatically without snapping
 * back to card 0. When no more pages exist (`!hasMore`), scrolling stops cleanly with natural
 * rubber-band bounce — items are never duplicated or modulo-cycled.
 */
export function PagedRailScrollView<T>({
  items,
  initialCount = RAIL_PAGE_SIZE,
  pageSize = RAIL_PAGE_SIZE,
  resetKey,
  infiniteLoop: _deprecatedInfiniteLoop = false,
  hasMore = false,
  isLoadingMore = false,
  getItemKey,
  renderItem,
  renderFooter,
  onReachEnd,
  onScroll,
  ...scrollProps
}: Omit<ScrollViewProps, "children" | "horizontal"> & {
  items: readonly T[];
  initialCount?: number;
  pageSize?: number;
  resetKey?: string;
  /** @deprecated Rails no longer modulo-loop; kept as optional no-op for caller compatibility. */
  infiniteLoop?: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  getItemKey?: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  renderFooter?: () => ReactNode;
  onReachEnd?: () => void;
}) {
  const uniqueItems = useMemo(() => {
    if (!getItemKey || items.length <= 1) return items;
    const seen = new Set<string>();
    const deduped: T[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const key = getItemKey(item, i);
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }
    return deduped;
  }, [getItemKey, items]);

  const [shown, setShown] = useState(initialCount);
  const scrollRef = useRef<ScrollView>(null);
  const initialCountRef = useRef(initialCount);
  initialCountRef.current = initialCount;
  const prevResetKeyRef = useRef(resetKey);
  const pendingRevealRef = useRef(false);
  const prevLengthRef = useRef(uniqueItems.length);
  const lastLoadedLengthRef = useRef<number | null>(null);
  const wasLoadingRef = useRef(isLoadingMore);
  const consecutiveEmptyLoadsRef = useRef(0);

  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) return;
    prevResetKeyRef.current = resetKey;
    pendingRevealRef.current = false;
    lastLoadedLengthRef.current = null;
    consecutiveEmptyLoadsRef.current = 0;
    setShown(initialCountRef.current);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [resetKey]);

  useEffect(() => {
    const prevLength = prevLengthRef.current;
    prevLengthRef.current = uniqueItems.length;
    if (uniqueItems.length <= prevLength) return;
    lastLoadedLengthRef.current = null;
    consecutiveEmptyLoadsRef.current = 0;
    setShown((count) => {
      if (!pendingRevealRef.current && count < prevLength) return count;
      pendingRevealRef.current = false;
      return Math.min(uniqueItems.length, Math.max(count, prevLength) + pageSize);
    });
  }, [pageSize, uniqueItems.length]);

  useEffect(() => {
    const wasLoading = wasLoadingRef.current;
    wasLoadingRef.current = isLoadingMore;
    if (wasLoading && !isLoadingMore) {
      lastLoadedLengthRef.current = null;
      if (
        pendingRevealRef.current &&
        hasMore &&
        shown >= uniqueItems.length &&
        consecutiveEmptyLoadsRef.current < 3
      ) {
        consecutiveEmptyLoadsRef.current += 1;
        onReachEnd?.();
      } else if (!hasMore) {
        pendingRevealRef.current = false;
      }
    }
  }, [hasMore, isLoadingMore, onReachEnd, shown, uniqueItems.length]);

  const renderedItems = useMemo(() => {
    const count = Math.min(shown, uniqueItems.length);
    return uniqueItems.slice(0, count).map((item, index) => renderItem(item, index));
  }, [renderItem, shown, uniqueItems]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScroll?.(event);
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      if (
        !isNearRailEnd({
          offset: contentOffset.x,
          viewportWidth: layoutMeasurement.width,
          contentWidth: contentSize.width,
        })
      ) {
        return;
      }

      if (shown < uniqueItems.length) {
        const nextShown = nextRailCount(shown, uniqueItems.length, pageSize);
        if (hasMore && !isLoadingMore && uniqueItems.length - nextShown <= pageSize * 2) {
          onReachEnd?.();
        }
        setShown((count) =>
          count >= uniqueItems.length ? count : nextRailCount(count, uniqueItems.length, pageSize),
        );
      } else if (hasMore && !isLoadingMore && onReachEnd) {
        if (lastLoadedLengthRef.current !== uniqueItems.length) {
          lastLoadedLengthRef.current = uniqueItems.length;
          pendingRevealRef.current = true;
          onReachEnd();
        }
      }
    },
    [hasMore, isLoadingMore, onReachEnd, onScroll, pageSize, shown, uniqueItems.length],
  );

  return (
    <RailScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={100}
      {...scrollProps}
      onScroll={handleScroll}
    >
      {renderedItems}
      {renderFooter?.()}
    </RailScrollView>
  );
}
