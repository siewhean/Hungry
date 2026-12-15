import type { SearchFilters } from "@/types/domain";
import { calculateDistanceMeters } from "@/lib/geo/distance";
import { CatalogReadError, catalogRequestScope, requireCurrentCatalogScope } from "./catalogReads";
import { withNetworkTimeout } from "./networkPolicy";

type Item = Record<string, unknown> & {
  lat: number;
  lng: number;
  dish_id: string;
  venue_id: string;
  building_id: string;
  venue_name: string;
  dietary_flags: string[];
  closed_until?: string | null;
  name: string;
  price: number;
};
type Snapshot = { source: string; asOf: number; items: Item[] };
// One Discover cell of drift. Even the largest 5 km search stays within the
// endpoint's 5.5 km envelope. Never move the anchor or extend TTL on a hit.
const MAX_ANCHOR_DISTANCE_METERS = 225;
let pending:
  | {
      scope: string;
      anchor: { latitude: number; longitude: number };
      until: number;
      promise: Promise<Snapshot & { accessUntil: number }>;
    }
  | undefined;

export function isOraclePhoneArea(lat?: number, lng?: number) {
  return (
    process.env.EXPO_PUBLIC_ORACLE_PHONE === "1" &&
    lat !== undefined &&
    lng !== undefined &&
    lat >= 1.29 &&
    lat <= 1.39 &&
    lng >= 103.635 &&
    lng <= 103.76
  );
}

export function usesPhoneSample(filters: SearchFilters) {
  return (
    isOraclePhoneArea(filters.latitude, filters.longitude) &&
    !filters.query.trim() &&
    !filters.areaName &&
    !filters.openOnly &&
    !filters.foodTypeTag &&
    !filters.cuisineTags?.length &&
    !filters.cuisineKeywords?.length &&
    !filters.stapleKeywords?.length &&
    !filters.categories.length &&
    filters.radius > 0 &&
    filters.radius <= 5000
  );
}

type DetailRequest = { dishId: string } | { venueId: string };
async function fetchPage(
  input: DetailRequest | { lat: number; lng: number },
): Promise<Snapshot & { accessUntil: number }> {
  const { File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
  const secure = require("expo-secure-store") as typeof import("expo-secure-store");
  const key = "hungry.phone.catalogue.v1";
  const incoming = new File(Paths.cache, "hungry-phone.json");
  const pairing = incoming.exists;
  const raw = pairing ? await incoming.text() : await secure.getItemAsync(key);
  if (!raw) throw new CatalogReadError("Phone pairing required", "contract");
  const access = JSON.parse(raw);
  if (
    access?.url !== "https://api.usehungry.com/hungry-phone" ||
    typeof access.token !== "string" ||
    access.token.length < 40 ||
    !Number.isFinite(access.expires) ||
    access.expires * 1000 <= Date.now()
  )
    throw new CatalogReadError("Phone pairing expired", "contract");
  if (pairing) {
    await secure.setItemAsync(key, raw, {
      keychainAccessible: secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    if (incoming.exists) incoming.delete();
  }
  const result = await withNetworkTimeout(async (signal) => {
    const response = await fetch(access.url + ("lat" in input ? "/v1/nearby" : "/v1/detail"), {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + access.token },
      body: JSON.stringify(input),
      signal,
    });
    if (!response.ok)
      throw new CatalogReadError(
        "Phone catalogue unavailable",
        response.status >= 500 ? "server" : "contract",
      );
    return (await response.json()) as Snapshot;
  }, 6000);
  if (
    result.source !== "HUNGRYDB" ||
    !Number.isFinite(result.asOf) ||
    Math.abs(Date.now() - result.asOf * 1000) > 600000 ||
    !Array.isArray(result.items) ||
    !result.items.every(
      (item) =>
        item?.dish_id &&
        item.venue_id &&
        item.building_id &&
        item.venue_name &&
        Array.isArray(item.dietary_flags) &&
        item.name &&
        item.price > 0 &&
        Number.isFinite(item.lat) &&
        Number.isFinite(item.lng),
    )
  )
    throw new CatalogReadError("Invalid phone catalogue", "contract");
  return { ...result, accessUntil: access.expires * 1000 };
}

export async function phoneDishes(lat: number, lng: number, radius: number) {
  const scope = catalogRequestScope();
  const latitude = Math.round(lat * 500) / 500,
    longitude = Math.round(lng * 500) / 500;
  const location = { latitude: lat, longitude: lng };
  if (
    !pending ||
    pending.scope !== scope ||
    Date.now() >= pending.until ||
    !(calculateDistanceMeters(pending.anchor, location) <= MAX_ANCHOR_DISTANCE_METERS)
  ) {
    pending = {
      scope,
      anchor: { latitude, longitude },
      until: Date.now() + 30000,
      promise: fetchPage({ lat: latitude, lng: longitude }),
    };
  }
  const entry = pending;
  const snap = await entry.promise.catch((error) => {
    if (pending === entry) pending = undefined;
    throw error;
  });
  requireCurrentCatalogScope(scope);
  if (Date.now() >= snap.accessUntil) {
    if (pending === entry) pending = undefined;
    throw new CatalogReadError("Phone pairing expired", "contract");
  }
  if (Math.abs(Date.now() - snap.asOf * 1000) > 600000) {
    if (pending === entry) pending = undefined;
    throw new CatalogReadError("Expired phone catalogue", "contract");
  }
  // Reapply the precise location and radius for each caller. Never cache a
  // filtered result, or the next radius or preference change could lose dishes.
  return snap.items.flatMap((item) => {
    const distance = calculateDistanceMeters(location, { latitude: item.lat, longitude: item.lng });
    if (!(distance <= radius)) return [];
    return [
      {
        ...item,
        // HUNGRYDB includes same-name backfills without row-level confidence.
        // Use the existing workbook baseline until the source is verified.
        taste_confidence: item.taste_vector ? 0.3 : 0,
        distance_meters: distance,
      },
    ];
  });
}

export async function phoneDetail(input: DetailRequest): Promise<Item[]> {
  if (process.env.EXPO_PUBLIC_ORACLE_PHONE !== "1") return [];
  const scope = catalogRequestScope();
  const { items, asOf, accessUntil } = await fetchPage(input);
  requireCurrentCatalogScope(scope);
  if (Date.now() >= accessUntil) throw new CatalogReadError("Phone pairing expired", "contract");
  if (!items.length) return [];
  const venue =
    "venueId" in input
      ? input.venueId
      : items.find((row) => row.dish_id === input.dishId)?.venue_id;
  if (!venue || items.some((row) => row.venue_id !== venue))
    throw new CatalogReadError("Mismatched venue", "contract");
  return items.map((row) => ({
    ...row,
    snapshotExpiresAt: Math.min(accessUntil, asOf * 1000 + 600000),
    taste_confidence: row.taste_vector ? 0.3 : 0,
  }));
}
