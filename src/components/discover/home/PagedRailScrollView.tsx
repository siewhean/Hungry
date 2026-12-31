import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  FlatList as NativeFlatList,
  Platform,
  StyleSheet,
  View,
  type FlatListProps,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from "react-native";
import { FlatList as GestureFlatList } from "react-native-gesture-handler";

import { RailRingDividerCard } from "@/components/discover/home/RailRingDividerCard";
import { RailTouchContext } from "@/components/ui/railPress";
import { isNearRailEnd, nextRailCount, RAIL_PAGE_SIZE } from "@/features/discover/railPaging";

const BaseFlatList = (
  Platform.OS === "web" ? NativeFlatList : GestureFlatList
) as typeof NativeFlatList;

type WrappedEntry<T> =
  | { entryKind: "item"; key: string; item: T; originalIndex: number }
  | { entryKind: "wrap_divider"; key: string; label: string };

/**
 * A virtualized sideways row that opens on `initialCount` unique cards and reveals more as the
 * diner nears the end. On native it uses gesture-handler's `FlatList` inside `RailTouchContext`
 * so multi-touch rails and tap-while-decelerating stay smooth even for endless streams.
 *
 * `resetKey` puts it back on its first cards only when `resetKey` actually changes (a chip, area,
 * or session refresh changed), never when `initialCount` or `items.length` grows.
 *
 * By default (`wrapAround = false`), items are strictly unique and never duplicated or
 * modulo-cycled. Fixed curated strips (e.g. Hawker Classics) may explicitly opt in to
 * `wrapAround` to append a visible restart marker before repeating items smoothly.
 */
export function PagedRailScrollView<T>({
  items,
  initialCount = RAIL_PAGE_SIZE,
  pageSize = RAIL_PAGE_SIZE,
  resetKey,
  infiniteLoop: _deprecatedInfiniteLoop = false,
  wrapAround = false,
  wrapDividerLabel = "Start",
  wrapDividerHeight,
  hasMore = false,
  isLoadingMore = false,
  getItemKey,
  renderItem,
  renderFooter,
  onReachEnd,
  onScroll,
  contentContainerStyle,
  ...scrollProps
}: Omit<ScrollViewProps, "children" | "horizontal"> & {
  items: readonly T[];
  initialCount?: number;
  pageSize?: number;
  resetKey?: string;
  /** @deprecated Rails no longer silently modulo-loop; use `wrapAround` for fixed strips. */
  infiniteLoop?: boolean;
  /** Explicitly opt in to visible wraparound cycles for finite curated rails (e.g. Food Styles). */
  wrapAround?: boolean;
  wrapDividerLabel?: string;
  wrapDividerHeight?: number;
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
  const [wrapCycles, setWrapCycles] = useState(1);
  const listRef = useRef<NativeFlatList<WrappedEntry<T>>>(null);
  const initialCountRef = useRef(initialCount);
  useEffect(() => {
    initialCountRef.current = initialCount;
  }, [initialCount]);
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
    setWrapCycles(1);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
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

  const data = useMemo<WrappedEntry<T>[]>(() => {
    const baseCount = Math.min(shown, uniqueItems.length);
    const entries: WrappedEntry<T>[] = [];
    for (let i = 0; i < baseCount; i += 1) {
      const item = uniqueItems[i];
      const baseKey = getItemKey ? getItemKey(item, i) : String(i);
      entries.push({ entryKind: "item", key: baseKey, item, originalIndex: i });
    }
    if (wrapAround && !hasMore && uniqueItems.length >= 2 && baseCount >= uniqueItems.length) {
      const maxCycles = Math.min(wrapCycles, 8);
      for (let cycle = 1; cycle < maxCycles; cycle += 1) {
        entries.push({
          entryKind: "wrap_divider",
          key: `wrap-divider-${cycle}`,
          label: wrapDividerLabel,
        });
        for (let i = 0; i < uniqueItems.length; i += 1) {
          const item = uniqueItems[i];
          const baseKey = getItemKey ? getItemKey(item, i) : String(i);
          entries.push({
            entryKind: "item",
            key: `${baseKey}::cycle-${cycle}`,
            item,
            originalIndex: i,
          });
        }
      }
    }
    return entries;
  }, [getItemKey, hasMore, shown, uniqueItems, wrapAround, wrapCycles, wrapDividerLabel]);

  const flattenedContent = useMemo(
    () => StyleSheet.flatten(contentContainerStyle) ?? {},
    [contentContainerStyle],
  );
  const itemGap = typeof flattenedContent.gap === "number" ? flattenedContent.gap : 0;
  const normalizedContentStyle = useMemo(() => {
    if (!itemGap) return contentContainerStyle;
    const { gap: _removedGap, ...rest } = flattenedContent;
    return rest;
  }, [contentContainerStyle, flattenedContent, itemGap]);

  const ItemSeparator = useMemo(
    () => (itemGap > 0 ? () => <View style={{ width: itemGap }} /> : undefined),
    [itemGap],
  );

  const advanceIfNeeded = useCallback(() => {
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
    } else if (wrapAround && !hasMore && uniqueItems.length >= 2) {
      setWrapCycles((c) => (c < 8 ? c + 1 : c));
    }
  }, [hasMore, isLoadingMore, onReachEnd, pageSize, shown, uniqueItems.length, wrapAround]);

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
      advanceIfNeeded();
    },
    [advanceIfNeeded, onScroll],
  );

  const renderEntry = useCallback(
    ({ item: entry }: { item: WrappedEntry<T>; index: number }) => {
      if (entry.entryKind === "wrap_divider") {
        return <RailRingDividerCard label={entry.label} kind="wrap" height={wrapDividerHeight} />;
      }
      return <>{renderItem(entry.item, entry.originalIndex)}</>;
    },
    [renderItem, wrapDividerHeight],
  );

  const footerComponent = useMemo(() => {
    if (!renderFooter) return undefined;
    return <View style={itemGap > 0 ? { marginLeft: itemGap } : undefined}>{renderFooter()}</View>;
  }, [itemGap, renderFooter]);

  const listProps = {
    ...scrollProps,
    allowTapsWhileScrolling: true,
    keyboardShouldPersistTaps: "handled",
  } as Partial<FlatListProps<WrappedEntry<T>>>;

  return (
    <RailTouchContext.Provider value>
      <BaseFlatList
        ref={listRef}
        data={data}
        keyExtractor={(entry) => entry.key}
        renderItem={renderEntry}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={100}
        windowSize={5}
        initialNumToRender={Math.max(4, Math.min(initialCount, 10))}
        maxToRenderPerBatch={6}
        removeClippedSubviews={Platform.OS !== "web"}
        onEndReachedThreshold={1.5}
        onEndReached={advanceIfNeeded}
        ItemSeparatorComponent={ItemSeparator}
        ListFooterComponent={footerComponent}
        contentContainerStyle={normalizedContentStyle}
        {...listProps}
        onScroll={handleScroll}
      />
    </RailTouchContext.Provider>
  );
}
