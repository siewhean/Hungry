import { buildBrowseRequest, normalizeQuery, type BrowseMode } from "@/features/search/browseGrid";
import { parseFilterIds } from "@/features/search/browseFilters";
import { parseSearchQuery } from "@/features/search/queryParser";
import {
  applySingaporeSearchScope,
  parseSingaporeSearchScope,
} from "@/features/search/singaporeSearchScope";
import type { CatalogCoordinate, CatalogPageRequest } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";

export interface OpeningResultsInput {
  /** The text as typed on Search home. */
  text: string;
  /** The category chip picked on Search home; the results page opens with it as a filter. */
  category?: string;
  /** Rounded like the results page rounds it (roundCoordinate). */
  coordinate: CatalogCoordinate;
}

/**
 * The exact first-page request the results page sends when it opens for this text (its default
 * "Best match" order, the chip as a filter, the typed text read the way the results page reads
 * it). Asking for it while the diner is still typing means the results are in the catalogue cache
 * (or on their way) when Search is pressed: one request, never two. The results page and this
 * function must stay in step; resultsPrefetch.test.ts checks them against each other.
 */
export function buildOpeningResultsRequest(input: OpeningResultsInput): CatalogPageRequest {
  const typed = normalizeQuery(input.text);
  const parsed = parseSearchQuery(typed);
  // The results page reads a place or unit out of the text ("laksa near Bedok", "#01-23") and
  // searches the rest, scoped to that place; do the same so the request is identical.
  const scope = parseSingaporeSearchScope(parsed.text);
  return applySingaporeSearchScope(
    buildBrowseRequest({
      query: scope.terms,
      filters: parseFilterIds(input.category),
      sort: "relevance",
      coordinate: input.coordinate,
      parsed: { dietary: parsed.dietary, maxPrice: parsed.maxPrice },
      foodTypes: [],
    }),
    scope,
    false,
  );
}

/**
 * Starts the results page's first read for a suggestion the diner is pressing, so the page has it
 * by the time it opens. Failures are left to the page, which asks again and reports them.
 */
export function prefetchOpeningResults(input: OpeningResultsInput & { mode: BrowseMode }): void {
  const request = buildOpeningResultsRequest(input);
  if (!request.query || request.query.length < 2) return;
  const service = getCatalogRawService();
  const read = input.mode === "stalls" ? service.listVenues(request) : service.listDishes(request);
  read.catch(() => undefined);
}
