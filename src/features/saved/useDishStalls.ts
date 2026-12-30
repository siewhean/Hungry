import { useEffect, useRef, useState } from "react";

import { loadVenuesByIds } from "@/features/profile/loadVenuesByIds";
import { reportError } from "@/lib/monitoring/reportError";
import type { SavedDishCard } from "@/lib/services/types";
import type { VenueSummary } from "@/types/domain";

/**
 * The stalls behind a list of saved dishes, for their opening hours, in one batched read. Only
 * stalls not read yet are asked for, so saving one more dish does not read the whole list again.
 * A failed read is reported and leaves the hours off the rows; the next change tries again.
 */
export function useDishStalls(
  dishes: readonly SavedDishCard[],
  enabled = true,
): ReadonlyMap<string, VenueSummary> {
  const [stalls, setStalls] = useState<ReadonlyMap<string, VenueSummary>>(new Map());
  const asked = useRef(new Set<string>());
  const key = enabled
    ? [...new Set(dishes.flatMap((dish) => dish.venueId ?? []))].sort().join(",")
    : "";

  useEffect(() => {
    const missing = key.split(",").filter((id) => id && !asked.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => asked.current.add(id));
    loadVenuesByIds(missing)
      .then(({ venues }) => {
        setStalls((current) => new Map([...current, ...venues.map((v) => [v.id, v] as const)]));
      })
      .catch((error: unknown) => {
        missing.forEach((id) => asked.current.delete(id));
        reportError(error, { screen: "Favourites", action: "load_saved_dish_hours" });
      });
  }, [key]);

  return stalls;
}
