import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  ScrollViewProps,
} from "react-native";

import { RailScrollView } from "@/components/ui";
import { isNearRailEnd, nextRailCount, RAIL_PAGE_SIZE } from "@/features/discover/railPaging";

const MAX_INFINITE_RENDERED = 120;

/**
 * A sideways row that opens on `initialCount` cards and shows the next page as the diner nears
 * the end. `resetKey` puts it back on its first cards only when `resetKey` actually changes
 * (a chip, area, or session refresh changed), never when `initialCount` or `items.length` grows.
 * Once every card it holds is on show, nearing the end calls `onReachEnd`, and when new items
 * arrive asynchronously they are revealed automatically without snapping back to card 0.
 * When `infiniteLoop` is enabled and no more server pages remain (`!hasMore`), scrolling near
 * the end smoothly appends cycled items so every row supports endless Netflix-style scrolling.
 */
export function PagedRailScrollView<T>({
  items,
  initialCount = RAIL_PAGE_SIZE,
  pageSize = RAIL_PAGE_SIZE,
  resetKey,
  infiniteLoop = false,
  hasMore = false,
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
  infiniteLoop?: boolean;
  hasMore?: boolean;
  renderItem: (item: T, index: number) => ReactNode;
  renderFooter?: () => ReactNode;
  onReachEnd?: () => void;
}) {
  const [shown, setShown] = useState(initialCount);
  const scrollRef = useRef<ScrollView>(null);
  const initialCountRef = useRef(initialCount);
  initialCountRef.current = initialCount;
  const prevResetKeyRef = useRef(resetKey);
  const pendingRevealRef = useRef(false);
  const prevLengthRef = useRef(items.length);
  const lastLoopContentWidthRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) return;
    prevResetKeyRef.current = resetKey;
    pendingRevealRef.current = false;
    lastLoopContentWidthRef.current = null;
    setShown(initialCountRef.current);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [resetKey]);

  useEffect(() => {
    const prevLength = prevLengthRef.current;
    prevLengthRef.current = items.length;
    if (items.length <= prevLength) return;
    lastLoopContentWidthRef.current = null;
    setShown((count) => {
      if (!pendingRevealRef.current && count < prevLength) return count;
      pendingRevealRef.current = false;
      return Math.min(items.length, Math.max(count, prevLength) + pageSize);
    });
  }, [items.length, pageSize]);

  const renderedItems = useMemo(() => {
    if (!infiniteLoop || hasMore || items.length < 2 || shown <= items.length) {
      return items.slice(0, shown).map((item, index) => renderItem(item, index));
    }
    const targetCount = Math.min(shown, MAX_INFINITE_RENDERED);
    const nodes: ReactNode[] = [];
    for (let i = 0; i < targetCount; i += 1) {
      const item = items[i % items.length];
      if (i < items.length) {
        nodes.push(renderItem(item, i));
      } else {
        nodes.push(<Fragment key={`loop-${i}`}>{renderItem(item, i)}</Fragment>);
      }
    }
    return nodes;
  }, [infiniteLoop, items, renderItem, shown]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScroll?.(event);
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      if (
        isNearRailEnd({
          offset: contentOffset.x,
          viewportWidth: layoutMeasurement.width,
          contentWidth: contentSize.width,
        })
      ) {
        if (shown < items.length) {
          const nextShown = nextRailCount(shown, items.length, pageSize);
          if (items.length - nextShown <= pageSize * 2) {
            onReachEnd?.();
          }
          setShown((count) =>
            count >= items.length ? count : nextRailCount(count, items.length, pageSize),
          );
        } else if (hasMore && onReachEnd) {
          pendingRevealRef.current = true;
          onReachEnd();
        } else if (infiniteLoop && !hasMore && items.length >= 2) {
          if (lastLoopContentWidthRef.current !== contentSize.width) {
            lastLoopContentWidthRef.current = contentSize.width;
            onReachEnd?.();
            setShown((count) => Math.min(MAX_INFINITE_RENDERED, count + pageSize));
          }
        } else if (onReachEnd) {
          pendingRevealRef.current = true;
          onReachEnd();
        }
      }
    },
    [hasMore, infiniteLoop, items.length, onReachEnd, onScroll, pageSize, shown],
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
