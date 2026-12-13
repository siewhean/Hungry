import { useEffect, useState } from "react";

import { roundCoordinate } from "@/features/search/browseGrid";
import { buildOpeningResultsRequest } from "@/features/search/resultsPrefetch";
import { canonicalizeSearchTypo } from "@/features/search/sgAliases";
import { reportError } from "@/lib/monitoring/reportError";
import {
  CatalogRateLimitedError,
  type CatalogRawDishCard,
  type CatalogRawVenueCard,
} from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";

/** How many dishes and stalls Search home lists under the suggestions while the user types. */
export const TYPEAHEAD_DISH_LIMIT = 3;
export const TYPEAHEAD_STALL_LIMIT = 2;
/** Longer than the suggestion debounce: this is two page requests, not one. */
export const TYPEAHEAD_DEBOUNCE_MS = 300;

export type TypeaheadMatches =
  | { status: "idle" | "loading"; dishes: []; stalls: []; releaseId?: undefined }
  | {
      /**
       * "refining": the answer for a shorter text that this text extends ("chick" while
       * "chicken" loads), shown instead of a blank skeleton until the new answer lands.
       */
      status: "ready" | "error" | "refining";
      dishes: CatalogRawDishCard[];
      stalls: CatalogRawVenueCard[];
      releaseId?: string;
    };

const IDLE: TypeaheadMatches = { status: "idle", dishes: [], stalls: [] };
const LOADING: TypeaheadMatches = { status: "loading", dishes: [], stalls: [] };

/**
 * The top dishes and stalls for the text being typed, so Search home can show answers before
 * the user opens the full results. Kept with the text they answer, so a slow reply for old text
 * is never shown under new text. A failure is reported once and shown as "error"; a rate limit
 * (a fast typist) is shown the same way but not reported.
 *
 * It sends the results page's own first-page request (buildOpeningResultsRequest: same text
 * reading, chip, order, page size and position) and shows the top few. The catalogue keeps that
 * page for a minute and joins a request still on its way, so pressing Search opens results that
 * are already loaded instead of starting the same search again.
 */
export function useTypeaheadMatches(
  query: string,
  enabled: boolean,
  category?: string,
): TypeaheadMatches {
  const [answer, setAnswer] = useState<{ query: string; matches: TypeaheadMatches } | null>(null);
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

  // The chip changes the request, so an answer is kept with both.
  const key = `${category ?? ""}|${query}`;

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const answerKey = `${category ?? ""}|${query}`;
    const timer = setTimeout(() => {
      const service = getCatalogRawService();
      const normalizedQuery = canonicalizeSearchTypo(query) || query;
      const request = buildOpeningResultsRequest({
        text: normalizedQuery,
        category,
        coordinate: { latitude, longitude },
      });
      Promise.all([service.listDishes(request), service.listVenues(request)])
        .then(([dishes, stalls]) => {
          if (!active) return;
          setAnswer({
            query: answerKey,
            matches: {
              status: "ready",
              dishes: dishes.items.slice(0, TYPEAHEAD_DISH_LIMIT),
              stalls: stalls.items.slice(0, TYPEAHEAD_STALL_LIMIT),
              releaseId: dishes.releaseId || undefined,
            },
          });
        })
        .catch((error) => {
          if (!(error instanceof CatalogRateLimitedError)) {
            reportError(error, { surface: "search_home", load: "typeahead_matches" });
          }
          if (active) {
            setAnswer({ query: answerKey, matches: { status: "error", dishes: [], stalls: [] } });
          }
        });
    }, TYPEAHEAD_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [category, enabled, query, latitude, longitude]);

  if (!enabled) return IDLE;
  if (answer?.query === key) return answer.matches;
  // Typing on from an answered text: keep its matches up (marked) rather than flash a skeleton.
  if (
    answer &&
    answer.matches.status === "ready" &&
    key.toLowerCase().startsWith(answer.query.toLowerCase()) &&
    answer.matches.dishes.length + answer.matches.stalls.length > 0
  ) {
    return { ...answer.matches, status: "refining" };
  }
  return LOADING;
}
