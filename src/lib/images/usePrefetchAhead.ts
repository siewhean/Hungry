import { useCallback, useEffect, useRef } from "react";
import type { ViewToken, ViewabilityConfig } from "react-native";

import { prefetchImage } from "@/features/navigation/prefetch";
import { photoUrisInRange, type GetPhotoUris } from "@/lib/images/photoUrisInRange";

/** Rows warmed as soon as a list's data arrives, before any of them is drawn. */
export const PREFETCH_INITIAL_ROWS = 12;
/** Rows warmed below the last one on screen, so photos are ready before the user scrolls to them. */
export const PREFETCH_AHEAD_ROWS = 16;

const VIEWABILITY_CONFIG: ViewabilityConfig = {
  itemVisiblePercentThreshold: 1,
  minimumViewTime: 0,
};

/**
 * Loads the photos of the rows just below the screen into the image cache (memory and disk), so
 * they are already decoded when the user scrolls to them instead of appearing mid-scroll.
 * Pass the returned props to a FlatList or FlashList. The callbacks are stable, as lists require.
 */
export function usePrefetchAhead<T>(
  items: readonly T[],
  getUris: GetPhotoUris<T>,
  options: { initial?: number; ahead?: number } = {},
) {
  const initial = options.initial ?? PREFETCH_INITIAL_ROWS;
  const ahead = options.ahead ?? PREFETCH_AHEAD_ROWS;
  const itemsRef = useRef(items);
  const getUrisRef = useRef(getUris);
  const aheadRef = useRef(ahead);
  const lastVisibleRef = useRef(-1);
  itemsRef.current = items;
  getUrisRef.current = getUris;
  aheadRef.current = ahead;

  const warm = useCallback((from: number, count: number) => {
    for (const uri of photoUrisInRange(itemsRef.current, getUrisRef.current, from, count)) {
      prefetchImage(uri);
    }
  }, []);

  // New data (first page, next page, a new search): warm the top rows and the rows just past
  // where the user is now.
  useEffect(() => {
    if (items.length === 0) {
      lastVisibleRef.current = -1;
      return;
    }
    warm(0, initial);
    if (lastVisibleRef.current >= 0) warm(lastVisibleRef.current + 1, aheadRef.current);
  }, [items, initial, warm]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      let last = -1;
      for (const token of viewableItems) {
        if (typeof token.index === "number" && token.index > last) last = token.index;
      }
      if (last < 0) return;
      lastVisibleRef.current = last;
      warm(last + 1, aheadRef.current);
    },
    [warm],
  );

  return { onViewableItemsChanged, viewabilityConfig: VIEWABILITY_CONFIG };
}
