import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { afterEach } from "node:test";

import { buildBrowseRequest, normalizeQuery } from "./browseGrid";
import { parseFilterIds } from "./browseFilters";
import { parseSearchQuery } from "./queryParser";
import { applySingaporeSearchScope, parseSingaporeSearchScope } from "./singaporeSearchScope";
import { buildOpeningResultsRequest, prefetchOpeningResults } from "./resultsPrefetch";
import type { CatalogPageRequest } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";

const at = { latitude: 1.34, longitude: 103.709 };

/** What the results page sends when it opens for `text` with `category` (its first load). */
function resultsPageOpening(text: string, category?: string): CatalogPageRequest {
  const parsed = parseSearchQuery(normalizeQuery(text));
  const scope = parseSingaporeSearchScope(parsed.text);
  const request = buildBrowseRequest({
    query: scope.terms,
    filters: parseFilterIds(category),
    sort: "relevance",
    coordinate: at,
    cursor: undefined,
    releaseId: undefined,
    buildingId: undefined,
    parsed: { dietary: parsed.dietary, maxPrice: parsed.maxPrice },
    foodTypes: [],
    mood: undefined,
  });
  return applySingaporeSearchScope(request, scope, false);
}

test("the typeahead asks for exactly the results page's first page", () => {
  for (const [text, category] of [
    ["laksa", undefined],
    ["  chicken   rice ", undefined],
    ["halal laksa under $5", undefined],
    ["laksa in jurong west", undefined],
    ["chicken rice #01-12", undefined],
    ["mee pok", "Noodles"],
    ["prata", "Halal"],
    ["laksa near bedok", undefined],
  ] as const) {
    assert.deepEqual(
      buildOpeningResultsRequest({ text, category, coordinate: at }),
      resultsPageOpening(text, category),
      text,
    );
  }
  const typed = buildOpeningResultsRequest({ text: "halal laksa under $5", coordinate: at });
  assert.equal(typed.query, "laksa");
  assert.deepEqual(typed.dietaryFlags, ["halal"]);
  assert.equal(typed.maxPrice, 5);
  assert.equal(typed.limit, 24);
  assert.equal(typed.sort, "relevance");
});

test("the results page still opens with the inputs the prefetch assumes", () => {
  // If one of these changes, update buildOpeningResultsRequest, or the prefetch stops being a cache hit.
  const screen = fs.readFileSync(
    path.join(process.cwd(), "src/app/screens/search/SearchResultsScreen.tsx"),
    "utf8",
  );
  assert.match(screen, /useState<BrowseSortId>\(initialSort \?\? "relevance"\)/);
  assert.match(screen, /const \[foodTypes, setFoodTypes\] = useState<readonly string\[\]>\(\[\]\)/);
  assert.match(screen, /parseFilterIds\(initialFilter\)/);
  assert.match(
    screen,
    /initialFilter=\{route\.params\?\.initialFilter \?\? route\.params\?\.foodTypeTag\}/,
  );
  assert.match(screen, /parseSingaporeSearchScope\(parsed\.text\)/);
  assert.match(screen, /const query = singaporeScope\.terms;/);
  assert.match(screen, /applySingaporeSearchScope\(\s*buildBrowseRequest\(/);
  assert.match(screen, /roundCoordinate\(effectiveCoordinate\.latitude\)/);
});

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  restore = undefined;
});

test("a pressed suggestion starts the results page's read in the right tab, and short text starts none", async () => {
  const { useSessionStore } = await import("@/store/useSessionStore");
  const prevGuest = useSessionStore.getState().isGuestBrowsing;
  useSessionStore.setState({ isGuestBrowsing: true });
  const service = getCatalogRawService();
  const originals = { listDishes: service.listDishes, listVenues: service.listVenues };
  const asked: [string, string | undefined][] = [];
  Object.assign(service, {
    listDishes: async (request: CatalogPageRequest) => {
      asked.push(["dishes", request.query]);
      throw new Error("offline");
    },
    listVenues: async (request: CatalogPageRequest) => {
      asked.push(["stalls", request.query]);
      return { items: [], releaseId: "r", totals: { venues: 0, dishes: 0 } };
    },
  });
  restore = () => {
    Object.assign(service, originals);
    useSessionStore.setState({ isGuestBrowsing: prevGuest });
  };

  prefetchOpeningResults({ text: "Laksa", coordinate: at, mode: "dishes" });
  prefetchOpeningResults({ text: "Laksa King", coordinate: at, mode: "stalls" });
  prefetchOpeningResults({ text: "l", coordinate: at, mode: "dishes" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  // The failed read is left to the results page; nothing is thrown here.
  assert.deepEqual(asked, [
    ["dishes", "Laksa"],
    ["stalls", "Laksa King"],
  ]);
});
