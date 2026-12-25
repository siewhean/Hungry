import { useEffect, useMemo, useState } from "react";

import { roundCoordinate } from "@/features/search/browseGrid";
import {
  FIRST_LETTER_DEBOUNCE_MS,
  narrowFirstLetter,
  orderMealsFirst,
  readsFirstLetter,
} from "@/features/search/firstLetter";
import { useTrustedPalate } from "@/features/recommendations/tasteSlates";
import { reportError } from "@/lib/monitoring/reportError";
import {
  CATALOG_FIRST_LETTER_DISH_LIMIT,
  CATALOG_FIRST_LETTER_STALL_LIMIT,
  CatalogRateLimitedError,
  catalogRequestKey,
  type CatalogFirstLetterAnswer,
  type CatalogFirstLetterRequest,
  type CatalogRawDishCard,
  type CatalogRawVenueCard,
} from "@/lib/services/catalog";
import { isRequestAbortedError } from "@/lib/services/requestAborted";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import type { DietaryFlag } from "@/types/domain";

export type FirstLetterMatches =
  | {
      /**
       * "idle": not one or two letters. "unavailable": this server has no first-letter read
       * (before 20261218100000), so no rows show. "error": the read failed; no rows show either.
       */
      status: "idle" | "loading" | "unavailable" | "error";
      dishes: [];
      stalls: [];
      basis?: undefined;
      releaseId?: undefined;
    }
  | {
      /** "refining": the answer for a shorter text, narrowed to this one while it loads. */
      status: "ready" | "refining";
      /** Meals first (orderMealsFirst), one per stall. */
      dishes: CatalogRawDishCard[];
      stalls: CatalogRawVenueCard[];
      basis: CatalogFirstLetterAnswer["basis"];
      releaseId?: string;
    };

const IDLE: FirstLetterMatches = { status: "idle", dishes: [], stalls: [] };
const UNAVAILABLE: FirstLetterMatches = { status: "unavailable", dishes: [], stalls: [] };
const FAILED: FirstLetterMatches = { status: "error", dishes: [], stalls: [] };
const LOADING: FirstLetterMatches = { status: "loading", dishes: [], stalls: [] };
const NO_DIET: readonly DietaryFlag[] = [];

function toMatches(answer: CatalogFirstLetterAnswer): FirstLetterMatches {
  return {
    status: "ready",
    dishes: orderMealsFirst(answer.dishes),
    stalls: answer.stalls,
    basis: answer.basis,
    releaseId: answer.releaseId || undefined,
  };
}

/**
 * Search answers for the first one or two letters typed (catalog_first_letter_search): dishes and
 * stalls whose name starts with them. A signed-in diner with a trusted palate (the same rule as
 * "Closest to your taste") gets them ranked by taste, and their dietary needs are kept; everyone
 * else gets what is popular. Lunch and dinner dishes come first.
 *
 * Search home and the results page send the same request, so one read serves both, and the
 * catalogue keeps each answer for a minute: a letter typed again (or deleted back to) shows at
 * once. A new letter waits FIRST_LETTER_DEBOUNCE_MS; a read for text typed past is called off on
 * the wire. On a server without the read, or when it fails, the rows are simply not shown.
 */
export function useFirstLetterMatches(query: string, enabled: boolean): FirstLetterMatches {
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const trustedPalate = useTrustedPalate();
  const dietaryPreferences = useProfileStore((state) => state.profile.dietaryPreferences);
  const permission = useLocationStore((state) => state.permission);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const { coordinate: effective } = getEffectiveLocation({
    permission,
    currentLocation,
    manualCoordinate,
  });
  const latitude = roundCoordinate(effective.latitude);
  const longitude = roundCoordinate(effective.longitude);
  const prefix = query.trim().toLowerCase();
  const reads = enabled && readsFirstLetter(prefix);

  // Guests get what is popular: no palate, no diet.
  const palate = isAuthenticated ? trustedPalate : undefined;
  const diet = isAuthenticated ? (dietaryPreferences ?? NO_DIET) : NO_DIET;
  const request = useMemo<CatalogFirstLetterRequest>(
    () => ({
      prefix,
      tasteVector: palate
        ? [palate.sweet, palate.spicy, palate.sour, palate.salty, palate.rich, palate.aromatic]
        : undefined,
      dietaryFlags: [...diet],
      coordinate: { latitude, longitude },
      dishLimit: CATALOG_FIRST_LETTER_DISH_LIMIT,
      stallLimit: CATALOG_FIRST_LETTER_STALL_LIMIT,
    }),
    [diet, latitude, longitude, palate, prefix],
  );
  const key = catalogRequestKey("first-letter-view", { ...request });

  const [answer, setAnswer] = useState<{
    key: string;
    prefix: string;
    matches: FirstLetterMatches;
  } | null>(null);
  // This server has no first-letter read: stop asking (and stop showing loading rows) this visit.
  const [unavailable, setUnavailable] = useState(false);
  // An answer the catalogue already holds shows in this render, with no loading row.
  const held = useMemo(() => {
    if (!reads) return null;
    const cached = getCatalogRawService().peekFirstLetter(request);
    return cached ? toMatches(cached) : null;
  }, [reads, request]);

  useEffect(() => {
    if (!reads || held || unavailable) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      getCatalogRawService()
        .listFirstLetter(request, { signal: controller.signal })
        .then((reply) => {
          if (!active) return;
          if (!reply) setUnavailable(true);
          setAnswer({
            key,
            prefix: request.prefix,
            matches: reply ? toMatches(reply) : UNAVAILABLE,
          });
        })
        .catch((error) => {
          // Called off because the text changed: the next read answers.
          if (isRequestAbortedError(error)) return;
          if (!(error instanceof CatalogRateLimitedError)) {
            reportError(error, { surface: "search", load: "first_letter_matches" });
          }
          if (active) setAnswer({ key, prefix: request.prefix, matches: FAILED });
        });
    }, FIRST_LETTER_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [held, key, reads, request, unavailable]);

  if (!reads) return IDLE;
  if (unavailable) return UNAVAILABLE;
  if (held) return held;
  if (answer?.key === key) return answer.matches;
  // Typing on from an answered letter ("c" to "ch"): its rows that still fit stay up, marked.
  if (
    answer &&
    answer.matches.status === "ready" &&
    prefix.startsWith(answer.prefix) &&
    prefix !== answer.prefix
  ) {
    const narrowed = narrowFirstLetter(answer.matches, prefix);
    if (narrowed.dishes.length + narrowed.stalls.length > 0) {
      return { ...answer.matches, ...narrowed, status: "refining" };
    }
  }
  return LOADING;
}
