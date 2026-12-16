import { useEffect, useRef, useState } from "react";

import { calculateDistanceMeters } from "@/lib/geo/distance";
import { CATALOG_PLACE_ENTER_RADIUS_METERS, type CatalogPlace } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import type { Coordinate } from "@/types/domain";

/** Once inside a place the phone stays "in" it until it is this far from the place's centre. */
export const CURRENT_PLACE_LEAVE_RADIUS_METERS = 220;
/** A slow lookup must not hold Discover back: after this the area feed loads without a place. */
export const CURRENT_PLACE_LOOKUP_TIMEOUT_MS = 3_000;
/** ~11 m, so GPS jitter inside a building does not repeat the lookup. */
const COORDINATE_DECIMALS = 4;

function roundCoordinate(value: number) {
  const factor = 10 ** COORDINATE_DECIMALS;
  return Math.round(value * factor) / factor;
}

/**
 * Whether the phone is still inside a place it was already found in. Entering takes a stall
 * within CATALOG_PLACE_ENTER_RADIUS_METERS; leaving needs the larger radius, so the label does
 * not flicker between "JEM" and the area at the edge.
 */
export function isStillInPlace(place: CatalogPlace, coordinate: Coordinate): boolean {
  if (place.latitude === undefined || place.longitude === undefined) return false;
  return (
    calculateDistanceMeters(coordinate, {
      latitude: place.latitude,
      longitude: place.longitude,
    }) <= CURRENT_PLACE_LEAVE_RADIUS_METERS
  );
}

/** One retry shares the original deadline, and a cancelled result cannot update the next scope. */
export function startCurrentPlaceLookup(
  read: () => Promise<CatalogPlace[]>,
  onResolved: (place: CatalogPlace | undefined) => void,
): () => void {
  let active = true;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    active = false;
    clearTimeout(timer);
    if (retryTimer) clearTimeout(retryTimer);
  };
  const finish = (next: CatalogPlace | undefined) => {
    if (!active) return;
    cancel();
    onResolved(next);
  };
  const timer = setTimeout(() => finish(undefined), CURRENT_PLACE_LOOKUP_TIMEOUT_MS);
  const lookup = (canRetry: boolean) =>
    read()
      .then((places) => finish(places[0]))
      .catch(() => {
        if (canRetry && active) retryTimer = setTimeout(() => void lookup(false), 2_000);
        else finish(undefined);
      });
  void lookup(true);
  return cancel;
}

/**
 * The mall, hawker centre or food court the phone is inside, or undefined. Pass null when the
 * position is not a real fix (no permission, or a manually picked area). A place the diner
 * picked by name comes as `pinned` and is used as it is: finding it again from its position
 * can land on a neighbouring building, or on nothing when the lookup is slow.
 */
export function useCurrentPlace(coordinate: Coordinate | null, pinned?: CatalogPlace) {
  const lookup = useCurrentPlaceLookup(pinned ? null : coordinate);
  const pinnedPlace = usePinnedPlace(pinned);
  return pinnedPlace ? { place: pinnedPlace, isResolving: false } : lookup;
}

/**
 * The place a picked id stands for now. When duplicate records of one mall are merged, a pick
 * saved earlier can name a record that no longer exists: then the place with the same name at
 * that spot takes over. Until the check answers (or when it fails), the pick is used as it is.
 */
export function pickedPlaceSuccessor(
  pinned: CatalogPlace,
  nearby: readonly CatalogPlace[],
): CatalogPlace | undefined {
  if (nearby.length === 0 || nearby.some((place) => place.id === pinned.id)) return undefined;
  const name = pinned.name.trim().toLowerCase();
  return nearby.find((place) => place.name.trim().toLowerCase() === name);
}

function usePinnedPlace(pinned: CatalogPlace | undefined) {
  const [successor, setSuccessor] = useState<{ forId: string; place: CatalogPlace }>();
  const pinnedId = pinned?.id;
  const pinnedLatitude = pinned?.latitude;
  const pinnedLongitude = pinned?.longitude;
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  useEffect(() => {
    if (!pinnedId || pinnedLatitude === undefined || pinnedLongitude === undefined) return;
    let active = true;
    getCatalogRawService()
      .listPlaces({
        coordinate: { latitude: pinnedLatitude, longitude: pinnedLongitude },
        radiusMeters: CATALOG_PLACE_ENTER_RADIUS_METERS,
        limit: 5,
      })
      .then((nearby) => {
        const current = pinnedRef.current;
        if (!active || !current) return;
        const next = pickedPlaceSuccessor(current, nearby);
        if (next) setSuccessor({ forId: pinnedId, place: next });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pinnedId, pinnedLatitude, pinnedLongitude]);
  if (!pinned) return undefined;
  return successor?.forId === pinned.id ? successor.place : pinned;
}

function useCurrentPlaceLookup(coordinate: Coordinate | null) {
  const latitude = coordinate ? roundCoordinate(coordinate.latitude) : null;
  const longitude = coordinate ? roundCoordinate(coordinate.longitude) : null;
  const [place, setPlace] = useState<CatalogPlace | undefined>();
  // The coordinate the current `place` answer is for; null while a lookup is pending.
  const [resolvedFor, setResolvedFor] = useState<string | null>(null);
  const placeRef = useRef<CatalogPlace | undefined>(undefined);
  placeRef.current = place;

  const key = latitude === null || longitude === null ? null : `${latitude},${longitude}`;

  useEffect(() => {
    if (latitude === null || longitude === null) {
      setPlace(undefined);
      setResolvedFor(null);
      return;
    }
    const here = { latitude, longitude };
    const known = placeRef.current;
    if (known && isStillInPlace(known, here)) {
      setResolvedFor(`${latitude},${longitude}`);
      return;
    }

    return startCurrentPlaceLookup(
      () =>
        getCatalogRawService().listPlaces({
          coordinate: here,
          radiusMeters: CATALOG_PLACE_ENTER_RADIUS_METERS,
          limit: 1,
        }),
      (next) => {
        setPlace(next);
        setResolvedFor(`${latitude},${longitude}`);
      },
    );
  }, [latitude, longitude]);

  const holdsPlace = Boolean(
    place &&
    latitude !== null &&
    longitude !== null &&
    isStillInPlace(place, { latitude, longitude }),
  );
  const isResolving = key !== null && resolvedFor !== key && !holdsPlace;
  return {
    place: key !== null && !isResolving ? place : undefined,
    /** True while the lookup for the current position has not answered yet. */
    isResolving,
  };
}
