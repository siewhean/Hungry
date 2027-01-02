import {
  SORTED_SINGAPORE_AREAS,
  type SingaporeArea,
} from "@/app/screens/onboarding/singaporeAreas";
import { nearestAreaName } from "@/features/location/areaSearch";
import { getNearestSingaporeAreaWithin } from "@/lib/geo/singaporeBuildings";
import { getEffectiveLocation } from "@/store/useLocationStore";

type Location = Parameters<typeof getEffectiveLocation>[0] & { manualLocation?: string };

const byName = (name: string) =>
  SORTED_SINGAPORE_AREAS.find((area) => area.name.toLowerCase() === name.toLowerCase());

/**
 * The area the person most likely eats around, from the location step they just answered: the area
 * they picked, or the one their phone is in. Nothing when the place is unknown or not in Singapore.
 */
export function suggestUsualArea(location: Location): SingaporeArea | undefined {
  const picked = location.manualLocation ? byName(location.manualLocation) : undefined;
  if (picked) return picked;
  const { coordinate, isApproximate } = getEffectiveLocation(location);
  if (isApproximate) return undefined;
  if (!getNearestSingaporeAreaWithin(coordinate.latitude, coordinate.longitude)) return undefined;
  return byName(nearestAreaName(coordinate, SORTED_SINGAPORE_AREAS));
}
