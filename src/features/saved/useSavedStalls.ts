import { useCallback, useEffect, useMemo, useState } from "react";

import { loadVenuesByIds } from "@/features/profile/loadVenuesByIds";
import { useRetryableLoad } from "@/features/profile/useRetryableLoad";
import { reportError } from "@/lib/monitoring/reportError";
import { useRememberedState } from "@/features/profile/useRememberedState";
import { useVisitedStallIds } from "@/features/profile/visitedStalls";
import { readCacheKey } from "@/store/useReadCacheStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import type { VenueSummary } from "@/types/domain";

export type SavedStallsState = {
  status: "loading" | "error" | "ready";
  /** Saved stalls, newest save first. */
  stalls: VenueSummary[];
  /** Saved ids that came back with no stall (closed or hidden). */
  missingCount: number;
  retry: () => void;
};

/**
 * The diner's saved stalls (`user_stall_interactions.is_saved`), newest first. The stall rows
 * come from the server in 50-id batches (`loadVenuesByIds`), so a saved stall that is not in the
 * cached directory still shows, and so does the 51st. Shared by the Stalls section, the Saved
 * map and the Saved search, so all three read one list.
 */
export function useSavedStalls(enabled = true): SavedStallsState {
  const interactions = useStallInteractionStore((state) => state.interactions);
  const savedStallIds = useMemo(
    () =>
      Object.values(interactions)
        .filter((interaction) => interaction.isSaved)
        .sort((left, right) => (right.savedAt ?? "").localeCompare(left.savedAt ?? ""))
        .map((interaction) => interaction.stallId),
    [interactions],
  );
  return useStallsByIds(savedStallIds, enabled, "saved stalls", "load_saved_stalls");
}

/**
 * The stalls the diner has been to (marked visited, or reviewed a dish at), most recent first,
 * read the same way as the saved ones. The ids are the Profile "Stalls" count's ids.
 */
export function useVisitedStalls(enabled = true): SavedStallsState {
  const visitedStallIds = useVisitedStallIds({ cachedOnly: false });
  return useStallsByIds(visitedStallIds, enabled, "visited stalls", "load_visited_stalls");
}

/** What the page keeps on the phone: the stalls of the last full read, in list order. */
type RememberedStalls = { stalls: VenueSummary[]; missingCount: number };
const REMEMBERED_STALLS = 60;

function useStallsByIds(
  stallIds: readonly string[],
  enabled: boolean,
  loadLabel: string,
  errorAction: string,
): SavedStallsState {
  const userId = useProfileStore((state) => state.profile.id);
  const isLoaded = useStallInteractionStore((state) => state.isLoaded);
  const loadInteractions = useStallInteractionStore((state) => state.loadInteractions);
  const loadForUser = useCallback(async () => {
    if (enabled) await loadInteractions(userId);
  }, [enabled, loadInteractions, userId]);
  const { failed: loadFailed, retry: retryInteractions } = useRetryableLoad(loadForUser, loadLabel);
  // The last list this account saw fills the page on the first frame; the reads below refresh it.
  const [remembered, , remember] = useRememberedState<RememberedStalls>(
    enabled ? readCacheKey(userId, `stalls:${errorAction}`) : null,
  );
  const [venues, setVenues] = useState<Map<string, VenueSummary> | null>(null);
  const [missingCount, setMissingCount] = useState(0);
  const [venuesFailed, setVenuesFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const idsKey = stallIds.join(",");

  useEffect(() => {
    if (!enabled || !isLoaded) return undefined;
    const ids = idsKey ? idsKey.split(",") : [];
    if (ids.length === 0) {
      setVenues(new Map());
      setMissingCount(0);
      remember({ stalls: [], missingCount: 0 });
      return undefined;
    }
    let active = true;
    setVenuesFailed(false);
    loadVenuesByIds(ids)
      .then((result) => {
        if (!active) return;
        const byId = new Map(result.venues.map((row) => [row.id, row]));
        setVenues(byId);
        setMissingCount(result.missingCount);
        remember({
          stalls: ids.flatMap((id) => byId.get(id) ?? []).slice(0, REMEMBERED_STALLS),
          missingCount: result.missingCount,
        });
      })
      .catch((error) => {
        reportError(error, { screen: "Favourites", action: errorAction });
        if (active) setVenuesFailed(true);
      });
    return () => {
      active = false;
    };
  }, [enabled, errorAction, idsKey, isLoaded, reloadKey, remember]);

  const stalls = useMemo(
    () => (venues ? stallIds.flatMap((id) => venues.get(id) ?? []) : []),
    [stallIds, venues],
  );

  const retry = useCallback(() => {
    retryInteractions();
    setReloadKey((key) => key + 1);
  }, [retryInteractions]);

  // Until the fresh read lands, the remembered list stays on screen, and a failed refresh keeps it.
  if ((!isLoaded || venues === null) && remembered) {
    return {
      status: "ready",
      stalls: remembered.stalls,
      missingCount: remembered.missingCount,
      retry,
    };
  }
  const status =
    loadFailed || venuesFailed ? "error" : !isLoaded || venues === null ? "loading" : "ready";
  return { status, stalls, missingCount, retry };
}
