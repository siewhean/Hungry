import { SORTED_SINGAPORE_AREAS } from "@/app/screens/onboarding/singaporeAreas";
import { SINGAPORE_MRT_STATIONS } from "@/lib/geo/singaporeMrtStations.generated";
import type { CatalogPageRequest } from "@/lib/services/catalog";

const AREA_RADIUS_METERS = 2_500;
const MRT_RADIUS_METERS = 1_200;
const UNIT_PATTERN = /(?:^|\s)(#\s*([0-9]{1,2})\s*[-–]\s*([0-9]{1,3}[a-z]?))(?=\s|$)/iu;

const areaNames = SORTED_SINGAPORE_AREAS.flatMap((area) => {
  const aliases = [area.name, ...(area.keywords ?? [])];
  return aliases.map((alias, index) => ({
    name: alias,
    area,
    alias: index > 0,
  }));
}).sort(
  (left, right) => right.name.length - left.name.length || Number(left.alias) - Number(right.alias),
);

export function parseSingaporeSearchScope(input: string) {
  const unit = UNIT_PATTERN.exec(input);
  const unitNumber = unit ? `#${unit[2].padStart(2, "0")}-${unit[3].toUpperCase()}` : undefined;
  const withoutUnit = input.replace(UNIT_PATTERN, " ").trim().replace(/\s+/g, " ");

  const locationSuffix = / (?:near|in|at) (.+)$/i.exec(withoutUnit);
  const place = locationSuffix?.[1] ?? withoutUnit;
  const placeKey = place.replace(/\s+mrt(?:\s+station)?$/i, "").toLowerCase();
  const isExplicitMrt = placeKey !== place.toLowerCase();
  const area = isExplicitMrt
    ? undefined
    : areaNames.find((candidate) => candidate.name.toLowerCase() === placeKey)?.area;
  const station =
    !area && Object.hasOwn(SINGAPORE_MRT_STATIONS, placeKey)
      ? SINGAPORE_MRT_STATIONS[placeKey]
      : undefined;
  const terms = locationSuffix ? withoutUnit.slice(0, locationSuffix.index) : "";
  if (area) {
    return {
      terms,
      unitNumber,
      location: { coordinate: area.coordinate, name: area.name, radiusMeters: AREA_RADIUS_METERS },
    };
  }
  if (station) {
    const [latitude, longitude] = station;
    return {
      terms,
      unitNumber,
      location: {
        coordinate: { latitude, longitude },
        name: `${place.replace(/\s+mrt(?:\s+station)?$/i, "")} MRT`,
        radiusMeters: MRT_RADIUS_METERS,
      },
    };
  }
  return { terms: withoutUnit, unitNumber, location: undefined };
}

export function applySingaporeSearchScope(
  request: CatalogPageRequest,
  scope: ReturnType<typeof parseSingaporeSearchScope>,
  nationwide: boolean,
): CatalogPageRequest {
  const query = [request.query, scope.unitNumber].filter(Boolean).join(" ") || undefined;
  return {
    ...request,
    query,
    ...(nationwide ? { radiusMeters: undefined } : {}),
    ...(scope.location && !nationwide && !request.buildingId
      ? { coordinate: scope.location.coordinate, radiusMeters: scope.location.radiusMeters }
      : {}),
    ...(scope.unitNumber && !scope.location && !request.buildingId && !nationwide
      ? { radiusMeters: AREA_RADIUS_METERS }
      : {}),
  };
}
