import { useCallback, useEffect, useRef, useState } from "react";

import {
  buildRadiusRings,
  ENDLESS_ERROR_RETRY_COOLDOWN_MS,
  formatRingDividerLabel,
  type EndlessRailItem,
} from "@/features/discover/useEndlessDishRail";
import { reportError } from "@/lib/monitoring/reportError";
import type { CatalogPageRequest, CatalogRawVenueCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import type { BuildingSummary, DietaryFlag, DishDetail, VenueSummary } from "@/types/domain";

export const ENDLESS_VENUE_PAGE = 36;

export interface EndlessVenueCardItem {
  building: BuildingSummary;
  venue: VenueSummary;
  topDish: DishDetail | undefined;
}

export function catalogVenueToRailItem(
  card: CatalogRawVenueCard,
  fallbackAreaName = "Nearby",
): EndlessVenueCardItem {
  const buildingName = card.buildingName?.trim() || fallbackAreaName;
  const building: BuildingSummary = {
    id: card.buildingId || `bld-${card.id}`,
    name: buildingName,
    type:
      card.buildingType === "mall" ||
      card.buildingType === "food_court" ||
      card.buildingType === "restaurant" ||
      card.buildingType === "mixed_development" ||
      card.buildingType === "cafe" ||
      card.buildingType === "bar_bistro" ||
      card.buildingType === "chain_outlet" ||
      card.buildingType === "hawker_centre"
        ? card.buildingType
        : "hawker_centre",
    coordinate: {
      latitude: card.latitude ?? 0,
      longitude: card.longitude ?? 0,
    },
    floors: [],
    venueCount: 1,
    isClosedToday: false,
    heroDishId: card.representativeDish?.id ?? "",
  };
  const venue: VenueSummary = {
    id: card.id,
    buildingId: building.id,
    name: card.name,
    unitNumber: card.unitNumber ?? "",
    floor: card.floor ?? "",
    isOpen: card.isOpen ?? true,
    topDishId: card.representativeDish?.id ?? "",
    operatingHours: "",
    deliveryLinks: [],
    buildingName: card.buildingName,
    logoUrl: card.logoUrl,
    imageUrl: card.imageUrl ?? card.representativeDish?.imageUrl,
    mediaRightsStatus: card.mediaRightsStatus || undefined,
    latitude: card.latitude,
    longitude: card.longitude,
    distanceMeters: card.distanceMeters,
    googleRating: card.qualityRating,
    googleReviewCount: card.qualityReviewCount,
  };
  const rep = card.representativeDish;
  const topDish: DishDetail | undefined = rep
    ? {
        id: rep.id,
        venueId: card.id,
        venueName: card.name,
        buildingId: building.id,
        name: rep.name,
        imageUrl: rep.imageUrl ?? "",
        gallery: rep.imageUrl ? [rep.imageUrl] : [],
        price: rep.price ?? 0,
        priceRange: rep.price ? `$${rep.price.toFixed(2)}` : "",
        rating: card.qualityRating ?? 0,
        reviewCount: card.qualityReviewCount ?? 0,
        distanceMeters: card.distanceMeters ?? 0,
        tasteTags: [],
        tasteVector: card.tasteVector ?? {
          sweet: 5,
          spicy: 5,
          sour: 5,
          salty: 5,
          rich: 5,
          aromatic: 5,
        },
        tasteConfidence: card.tasteConfidence,
        dietaryFlags: [] as DietaryFlag[],
        mustOrder: false,
        availabilityFlags: [],
        reviews: [],
        unitNumber: card.unitNumber ?? "",
        floor: card.floor ?? "",
      }
    : undefined;
  return { building, venue, topDish };
}

function isNarrowedVenueRequest(request: Omit<CatalogPageRequest, "cursor" | "limit">): boolean {
  return Boolean(
    request.query?.trim() ||
    (request.cuisineTags && request.cuisineTags.length > 0) ||
    (request.foodKeywords && request.foodKeywords.length > 0) ||
    request.buildingId,
  );
}

type VenueRailState = {
  key: string;
  items: EndlessVenueCardItem[];
  entries: EndlessRailItem<EndlessVenueCardItem>[];
  ringIndex: number;
  inContinuation: boolean;
  cursor?: string;
  pendingDivider?: { key: string; label: string; dividerKind: "ring" | "continuation" };
  done: boolean;
  lastErrorAt?: number;
};

/**
 * Endless horizontal stall stream backed by `listVenues`, stepping outward through
 * `3 -> 6 -> 12 -> 25 km` rings with inline dividers and optional continuation to nearby
 * stalls (strictly preserving `dietaryFlags`).
 */
export function useEndlessVenueRail(
  request: Omit<CatalogPageRequest, "cursor" | "limit"> | null,
  options: {
    expandRings?: boolean;
    continuationOnExhaust?: boolean;
    fallbackAreaName?: string;
  } = {},
) {
  const expandRings = options.expandRings ?? Boolean(request?.coordinate);
  const continuationOnExhaust = options.continuationOnExhaust ?? expandRings;
  const fallbackAreaName = options.fallbackAreaName ?? "Nearby";
  const key = request ? JSON.stringify([request, expandRings, continuationOnExhaust]) : null;
  const [state, setState] = useState<VenueRailState | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const requestRef = useRef(request);
  const stateRef = useRef(state);
  const optionsRef = useRef({ expandRings, continuationOnExhaust, fallbackAreaName });

  useEffect(() => {
    requestRef.current = request;
  }, [request]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    optionsRef.current = { expandRings, continuationOnExhaust, fallbackAreaName };
  }, [continuationOnExhaust, expandRings, fallbackAreaName]);
  useEffect(() => {
    inFlight.current = null;
  }, [key]);

  const loadMore = useCallback(() => {
    const current = requestRef.current;
    if (!key || !current || inFlight.current === key) return;
    const prior = stateRef.current?.key === key ? stateRef.current : undefined;
    if (prior?.done) return;
    if (
      prior?.lastErrorAt !== undefined &&
      Date.now() - prior.lastErrorAt < ENDLESS_ERROR_RETRY_COOLDOWN_MS
    ) {
      return;
    }

    const {
      expandRings: canExpand,
      continuationOnExhaust: canContinue,
      fallbackAreaName: area,
    } = optionsRef.current;
    const rings = canExpand
      ? buildRadiusRings(current.radiusMeters)
      : [current.radiusMeters ?? 3000];
    const ringIndex = prior?.ringIndex ?? 0;
    const inContinuation = prior?.inContinuation ?? false;
    const activeRadius = rings[Math.min(ringIndex, rings.length - 1)];

    const pageRequest: CatalogPageRequest = inContinuation
      ? {
          coordinate: current.coordinate,
          radiusMeters: rings[rings.length - 1],
          ...(current.dietaryFlags?.length ? { dietaryFlags: current.dietaryFlags } : {}),
          sort: "quality",
          cursor: prior?.cursor,
          limit: ENDLESS_VENUE_PAGE,
        }
      : {
          ...current,
          ...(current.coordinate ? { radiusMeters: activeRadius } : {}),
          cursor: prior?.cursor,
          limit: ENDLESS_VENUE_PAGE,
        };

    inFlight.current = key;
    setLoadingKey(key);
    void getCatalogRawService()
      .listVenues(pageRequest)
      .then((page) => {
        if (inFlight.current !== key) return;
        setState((latest) => {
          const base: VenueRailState =
            latest?.key === key
              ? latest
              : {
                  key,
                  items: [],
                  entries: [],
                  ringIndex: 0,
                  inContinuation: false,
                  done: false,
                };
          const seen = new Set(base.items.map((item) => item.venue.id));
          const added = page.items
            .filter((card) => !seen.has(card.id))
            .map((card) => catalogVenueToRailItem(card, area));
          const nextEntries = added.length
            ? [
                ...base.entries,
                ...(base.pendingDivider
                  ? [
                      {
                        kind: "divider" as const,
                        key: base.pendingDivider.key,
                        label: base.pendingDivider.label,
                        dividerKind: base.pendingDivider.dividerKind,
                      },
                    ]
                  : []),
                ...added.map((item) => ({
                  kind: "item" as const,
                  key: item.venue.id,
                  data: item,
                })),
              ]
            : base.entries;

          const ringExhausted = !page.nextCursor || page.items.length === 0;
          let nextRingIndex = base.ringIndex;
          let nextInContinuation = base.inContinuation;
          let nextCursor = page.nextCursor;
          let nextPendingDivider = added.length ? undefined : base.pendingDivider;
          let done = false;

          if (ringExhausted) {
            if (canExpand && !base.inContinuation && base.ringIndex + 1 < rings.length) {
              const prevRadius = rings[base.ringIndex];
              nextRingIndex = base.ringIndex + 1;
              const nextRadius = rings[nextRingIndex];
              nextCursor = undefined;
              nextPendingDivider = {
                key: `ring-${nextRadius}`,
                label: formatRingDividerLabel(prevRadius, nextRadius),
                dividerKind: "ring",
              };
            } else if (
              canContinue &&
              !base.inContinuation &&
              Boolean(current.coordinate) &&
              isNarrowedVenueRequest(current)
            ) {
              nextInContinuation = true;
              nextCursor = undefined;
              nextPendingDivider = {
                key: "continuation-nearby-stalls",
                label: "More nearby stalls",
                dividerKind: "continuation",
              };
            } else {
              done = true;
              nextCursor = undefined;
            }
          }

          return {
            key,
            items: added.length ? [...base.items, ...added] : base.items,
            entries: nextEntries,
            ringIndex: nextRingIndex,
            inContinuation: nextInContinuation,
            cursor: nextCursor,
            pendingDivider: nextPendingDivider,
            done,
            lastErrorAt: undefined,
          };
        });
      })
      .catch((error: unknown) => {
        reportError(error, { surface: "discover_home_endless_venue_rail" });
        const now = Date.now();
        setState((latest) =>
          latest?.key === key
            ? { ...latest, lastErrorAt: now }
            : {
                key,
                items: [],
                entries: [],
                ringIndex: 0,
                inContinuation: false,
                done: false,
                lastErrorAt: now,
              },
        );
      })
      .finally(() => {
        if (inFlight.current === key) {
          inFlight.current = null;
          setLoadingKey(null);
        }
      });
  }, [key]);

  const activeState = state && state.key === key ? state : null;
  return {
    items: activeState ? activeState.items : EMPTY_ITEMS,
    entries: activeState ? activeState.entries : EMPTY_ENTRIES,
    loadMore,
    isLoadingMore: Boolean(key && loadingKey === key),
    hasMore: Boolean(key) && !activeState?.done,
  };
}

const EMPTY_ITEMS: EndlessVenueCardItem[] = [];
const EMPTY_ENTRIES: EndlessRailItem<EndlessVenueCardItem>[] = [];
