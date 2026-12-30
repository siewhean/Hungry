import { useCallback, useEffect, useRef, useState } from "react";

import { trackAnalyticsEvent } from "@/lib/analytics";
import { isExperimentAssignmentReady, useExperimentVariant } from "@/lib/experiments/experiments";
import { reportError } from "@/lib/monitoring/reportError";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { useWheelStore } from "@/store/useWheelStore";
import { fillNeedsLocation, loadWheelFill, type WheelFill } from "./fill";
import type { WheelPrefillStall } from "./prefill";
import { readSavedStallIds } from "./savedStallIds";

/**
 * What the app put on the wheel: the nearest open stalls when it opens (or the diner's saved ones
 * when it is opened from Saved), then whatever chip they tap. Changing the fill swaps only the
 * stalls the app added; the ones the diner added themselves stay.
 */
export function useWheelFill(options: {
  partyId: string | undefined;
  isHost: boolean;
  initialFill?: WheelFill;
}) {
  const { partyId, isHost, initialFill = "near" } = options;
  const permission = useLocationStore((s) => s.permission);
  const currentLocation = useLocationStore((s) => s.currentLocation);
  const manualCoordinate = useLocationStore((s) => s.manualCoordinate);
  const { coordinate, isApproximate } = getEffectiveLocation({
    permission,
    currentLocation,
    manualCoordinate,
  });
  // A guessed location would fill the wheel with stalls that are not near the diner.
  const origin = isApproximate ? undefined : coordinate;

  const [fill, setFill] = useState<WheelFill | null>(null);
  const [filling, setFilling] = useState(false);
  const [foundNone, setFoundNone] = useState(false);
  const [autoVenueIds, setAutoVenueIds] = useState<ReadonlySet<string>>(new Set());
  // Stalls added while closed (late at night), by venue id, with when they open.
  const [openings, setOpenings] = useState<{ venueId: string; label: string; opensAtMs: number }[]>(
    [],
  );
  const [now, setNow] = useState(() => Date.now());
  const autoIds = useRef<ReadonlySet<string>>(autoVenueIds);
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );

  const stillClosed = openings.filter((opening) => opening.opensAtMs > now);
  // Look at the clock again when the next one opens, so "Opens 7am" does not outlive the opening.
  const nextOpeningMs = stillClosed.length
    ? Math.min(...stillClosed.map((opening) => opening.opensAtMs))
    : undefined;
  useEffect(() => {
    if (nextOpeningMs === undefined) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, nextOpeningMs - Date.now()));
    return () => clearTimeout(timer);
  }, [nextOpeningMs, now]);

  const putOnWheel = useCallback((stalls: WheelPrefillStall[]) => {
    const wheel = useWheelStore.getState();
    for (const entry of wheel.entries) {
      if (autoIds.current.has(entry.venueId)) wheel.removeEntry(entry.id);
    }
    const added = stalls.filter(
      (stall) =>
        wheel.addEntry(stall.venueId, stall.buildingId, stall.label, stall.imageUrl, "prefill") ===
        "added",
    );
    autoIds.current = new Set(added.map((stall) => stall.venueId));
    setAutoVenueIds(autoIds.current);
    // Hours are in whole minutes, so count from the start of this one.
    const minuteStart = Math.floor(Date.now() / 60_000) * 60_000;
    setNow(Date.now());
    setOpenings(
      stalls.flatMap(({ venueId, opensAt, opensInMinutes }) =>
        opensAt && opensInMinutes !== undefined
          ? [{ venueId, label: opensAt, opensAtMs: minuteStart + opensInMinutes * 60_000 }]
          : [],
      ),
    );
    setFoundNone(stalls.length === 0);
  }, []);

  const load = useCallback(
    async (next: WheelFill, { first }: { first: boolean }) => {
      const version = ++request.current;
      const { profile } = useProfileStore.getState();
      setFilling(true);
      try {
        const stalls = await loadWheelFill(next, {
          origin,
          dietaryFlags: profile.dietaryPreferences,
          tasteVector: profile.tasteVector,
          savedStallIds: next === "saved" ? await readSavedStallIds() : [],
          savedDishIds: next === "saved" ? [...profile.favouriteDishIds].reverse() : [],
        });
        const wheel = useWheelStore.getState();
        if (request.current !== version || wheel.party?.status === "spinning") return;
        // The diner got ahead of the first fill by adding a stall themselves: leave their wheel.
        if (first && wheel.entries.length > 0) return;
        putOnWheel(stalls);
        setFill(next);
        trackAnalyticsEvent("wheel_prefilled", {
          party_id: wheel.party?.id,
          count: stalls.length,
          fill: next,
        });
      } catch (error) {
        reportError(error, { screen: "WheelLobby", action: "prefill" });
        if (request.current === version && !first) {
          useUIStore
            .getState()
            .showToast({ message: "Couldn't load those stalls. Try again.", tone: "error" });
        }
      } finally {
        if (request.current === version) setFilling(false);
      }
    },
    [origin?.latitude, origin?.longitude, putOnWheel],
  );

  // Once per wheel, for its host. A diner who opened the wheel from Saved asked for this fill.
  const asked = initialFill !== "near";
  const eligible =
    Boolean(partyId) && isHost && (!fillNeedsLocation(initialFill) || origin !== undefined);
  const variant = useExperimentVariant("wheel_prefill_v1", { enabled: eligible && !asked });
  // Wait for the arm (wheel_prefill_v1) so a late flag load cannot fill a control wheel.
  const ready = asked || isExperimentAssignmentReady("wheel_prefill_v1");
  const started = useRef(false);
  useEffect(() => {
    if (!eligible || !ready || started.current) return;
    started.current = true;
    if (!asked && variant === "control") return;
    if (useWheelStore.getState().entries.length > 0) return;
    void load(initialFill, { first: true });
  }, [asked, eligible, initialFill, load, ready, variant]);

  return {
    fill,
    filling,
    foundNone,
    hasLocation: origin !== undefined,
    /** Venue ids the app added; the rest are the diner's own. */
    autoVenueIds,
    opensAtByVenue: Object.fromEntries(
      stillClosed.map((opening) => [opening.venueId, opening.label]),
    ) as Record<string, string>,
    choose: (next: WheelFill) => void load(next, { first: false }),
  };
}
