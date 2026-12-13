import { calculateDistanceMeters } from "@/lib/geo/distance";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import type { Coordinate } from "@/types/domain";

/** A diner this close to a stall's pin counts as at the stall (a mall or hawker centre is wider than one unit). */
export const REVIEW_NEARBY_RADIUS_METERS = 300;

type LocationSnapshot = Parameters<typeof getEffectiveLocation>[0];

/**
 * Whether the diner should be asked "Did you try it?" before the review opens: the dish is not
 * tried or reviewed yet and the phone is not at the stall. No real position (permission denied,
 * only the default point) counts as away. A stall with no pin cannot be measured, so it never asks.
 */
export function needsTriedConfirmation(input: {
  isTried: boolean;
  hasReviewed: boolean;
  stallPoint: Coordinate | undefined;
  location: LocationSnapshot;
}): boolean {
  if (input.isTried || input.hasReviewed || !input.stallPoint) return false;
  const { coordinate, isApproximate } = getEffectiveLocation(input.location);
  if (isApproximate) return true;
  return calculateDistanceMeters(coordinate, input.stallPoint) > REVIEW_NEARBY_RADIUS_METERS;
}

/** Reads the location store at tap time, so the answer uses the latest fix. */
export function readNeedsTriedConfirmation(input: {
  isTried: boolean;
  hasReviewed: boolean;
  stallPoint: Coordinate | undefined;
}): boolean {
  return needsTriedConfirmation({ ...input, location: useLocationStore.getState() });
}
