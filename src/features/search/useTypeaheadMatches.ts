import { useEffect, useState } from "react";

import { roundCoordinate } from "@/features/search/browseGrid";
import { buildOpeningResultsRequest } from "@/features/search/resultsPrefetch";
import { canonicalizeSearchTypo } from "@/features/search/sgAliases";
import { reportError } from "@/lib/monitoring/reportError";
import { isRequestAbortedError } from "@/lib/services/requestAborted";
import {
  CatalogRateLimitedError,
  type CatalogRawDishCard,
  type CatalogRawVenueCard,
  withDishTasteVectors,
} from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";

/** How many dishes and stalls Search home lists under the suggestions while the user types. */
export const TYPEAHEAD_DISH_LIMIT = 3;
export const TYPEAHEAD_STALL_LIMIT = 2;
/**
 * Longer than the suggestion debounce: this is two page requests, not one, so they wait for a
 * real pause in the typing instead of going out between letters.
 */
export const TYPEAHEAD_DEBOUNCE_MS = 450;
/**
 * The two page reads start at three letters. Suggestions already answer from two; a two-letter
 * search matches most of the catalogue and costs the most to rank, for three rows nobody reads.
 */
export const TYPEAHEAD_MIN_CHARS = 3;

/** Whether this text is long enough for the dish and stall reads. */
export function readsTypeaheadPages(text: string): boolean {
  return text.trim().length >= TYPEAHEAD_MIN_CHARS;
}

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
 * are already loaded instead of starting the same search again. That is why it asks for the full
 * page (24) rather than the five rows it shows: a smaller page would be a different request, and
 * the results page would have to read again.
 *
 * Reads for text the diner has typed past are called off (on the wire too), so a fast typist
 * leaves at most one pair of reads running. The results page never sees that cancellation: once
 * it joins a read, the read runs to the end for it.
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

  const reads = enabled && readsTypeaheadPages(query);

  useEffect(() => {
    if (!reads) return;
    let active = true;
    const answerKey = `${category ?? ""}|${query}`;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const service = getCatalogRawService();
      const normalizedQuery = canonicalizeSearchTypo(query) || query;
      const request = buildOpeningResultsRequest({
        text: normalizedQuery,
        category,
        coordinate: { latitude, longitude },
      });
      const options = { signal: controller.signal };
      Promise.all([
        service.listDishes(request, { ...options, tasteVectors: "later" }),
        service.listVenues(request, options),
      ])
        .then(([dishes, stalls]) => {
          if (!active) return;
          setAnswer({
            query: answerKey,
            matches: buildTypeaheadMatchesFromPages(dishes, stalls),
          });
          // The rows shown need no taste vectors; the results page may, to rank Best match.
          void withDishTasteVectors(dishes);
        })
        .catch((error) => {
          // Called off because the text changed: the next read answers.
          if (isRequestAbortedError(error)) return;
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
      controller.abort();
    };
  }, [category, reads, query, latitude, longitude]);

  return resolveTypeaheadViewState(reads, key, answer);
}

/** Builds the bounded typeahead matches payload from full dish and stall result pages. */
export function buildTypeaheadMatchesFromPages(
  dishes: { items: CatalogRawDishCard[]; releaseId?: string },
  stalls: { items: CatalogRawVenueCard[] },
): TypeaheadMatches {
  return {
    status: "ready",
    dishes: dishes.items.slice(0, TYPEAHEAD_DISH_LIMIT),
    stalls: stalls.items.slice(0, TYPEAHEAD_STALL_LIMIT),
    releaseId: dishes.releaseId || undefined,
  };
}

/** Resolves the visible typeahead state (idle, ready, refining from a prefix, or loading). */
export function resolveTypeaheadViewState(
  reads: boolean,
  key: string,
  answer: { query: string; matches: TypeaheadMatches } | null,
): TypeaheadMatches {
  if (!reads) return IDLE;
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
