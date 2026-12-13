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
 * A sideways row that opens on `initialCount` cards and shows the next page as the diner nears
 * the end. `resetKey` puts it back on its first cards only when `resetKey` actually changes
 * (a chip, area, or session refresh changed), never when `initialCount` or `items.length` grows.
 * Once every card it holds is on show, nearing the end calls `onReachEnd`, and when new items
 * arrive asynchronously they are revealed automatically without snapping back to card 0.
 */
export function PagedRailScrollView<T>({
  items,
  initialCount = RAIL_PAGE_SIZE,
  pageSize = RAIL_PAGE_SIZE,
  resetKey,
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

  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) return;
    prevResetKeyRef.current = resetKey;
    pendingRevealRef.current = false;
    setShown(initialCountRef.current);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [resetKey]);

  useEffect(() => {
    const prevLength = prevLengthRef.current;
    prevLengthRef.current = items.length;
    if (items.length <= prevLength) return;
    setShown((count) => {
      if (!pendingRevealRef.current && count < prevLength) return count;
      pendingRevealRef.current = false;
      return Math.min(items.length, Math.max(count, prevLength) + pageSize);
    });
  }, [items.length, pageSize]);

  const visible = useMemo(() => items.slice(0, shown), [items, shown]);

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
        const nextShown = nextRailCount(shown, items.length, pageSize);
        if (shown >= items.length) {
          pendingRevealRef.current = true;
          onReachEnd?.();
        } else if (items.length - nextShown <= pageSize * 2) {
          onReachEnd?.();
        }
        setShown((count) =>
          count >= items.length ? count : nextRailCount(count, items.length, pageSize),
        );
      }
    },
    [items.length, onReachEnd, onScroll, pageSize, shown],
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
      {visible.map(renderItem)}
      {renderFooter?.()}
    </RailScrollView>
  );
}
