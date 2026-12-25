import { usualAreasFor } from "@/features/discover/usualAreas";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";

export const DISCOVER_AREA_RADIUS_METERS = 3000;
export const HOME_LAUNCH_AREA = usualAreasFor(["jurong-west"])[0];
/** 500 steps per degree ≈ a 220m grid: small GPS moves keep the same Discover read. */
const DISCOVER_GEOCELL_STEPS_PER_DEGREE = 500;

type DiscoverLocationInput = Pick<
  ReturnType<typeof useLocationStore.getState>,
  "permission" | "currentLocation" | "manualCoordinate" | "manualLocation"
> &
  Partial<Pick<ReturnType<typeof useLocationStore.getState>, "manualPlaceName">> & {
    usualAreaIds?: readonly string[];
  };

/**
 * The place and size of the read Home makes for a diner, from where they are. Home and the
 * Splash screen both build their read from this, so the read Splash starts is the same request
 * Home then joins instead of repeating.
 */
export function getDiscoverReadArgs(location: DiscoverLocationInput) {
  const effective = getEffectiveLocation(location);
  const needsAreaChoice = effective.isApproximate && !location.manualLocation;
  const fallbackArea = usualAreasFor(location.usualAreaIds ?? [])[0] ?? HOME_LAUNCH_AREA;
  const coordinate = needsAreaChoice ? fallbackArea.coordinate : effective.coordinate;
  return {
    // GPS jitter must not refetch Discover: reads are keyed on a ~200m grid cell.
    geoCellLatitude:
      Math.round(coordinate.latitude * DISCOVER_GEOCELL_STEPS_PER_DEGREE) /
      DISCOVER_GEOCELL_STEPS_PER_DEGREE,
    geoCellLongitude:
      Math.round(coordinate.longitude * DISCOVER_GEOCELL_STEPS_PER_DEGREE) /
      DISCOVER_GEOCELL_STEPS_PER_DEGREE,
    // Only a manual area pick asks the server for that planning area. A picked mall or food
    // centre reads around its own position instead: the area read centres on the planning
    // area (Jurong West is Jurong Point), not on the place the diner chose.
    areaName: location.manualPlaceName
      ? undefined
      : (location.manualLocation ?? (needsAreaChoice ? fallbackArea.name : undefined)),
    radiusMeters: DISCOVER_AREA_RADIUS_METERS,
    needsAreaChoice,
  };
}
