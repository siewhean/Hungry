import assert from "node:assert/strict";
import test from "node:test";

import type { CatalogRawDishCard, CatalogRawVenueCard } from "@/lib/services/catalog";
import {
  buildTypeaheadMatchesFromPages,
  readsTypeaheadPages,
  resolveTypeaheadViewState,
  TYPEAHEAD_DEBOUNCE_MS,
  TYPEAHEAD_DISH_LIMIT,
  TYPEAHEAD_MIN_CHARS,
  TYPEAHEAD_STALL_LIMIT,
} from "./useTypeaheadMatches";

test("readsTypeaheadPages enforces minimum trimmed query length and exported bounds", () => {
  assert.equal(TYPEAHEAD_MIN_CHARS, 3);
  assert.equal(TYPEAHEAD_DISH_LIMIT, 3);
  assert.equal(TYPEAHEAD_STALL_LIMIT, 2);
  assert.ok(TYPEAHEAD_DEBOUNCE_MS >= 300);

  assert.equal(readsTypeaheadPages(""), false);
  assert.equal(readsTypeaheadPages("  la  "), false);
  assert.equal(readsTypeaheadPages("lak"), true);
  assert.equal(readsTypeaheadPages("laksa"), true);
});

test("resolveTypeaheadViewState returns idle, ready, refining, and loading states", () => {
  assert.equal(resolveTypeaheadViewState(false, "|lak", null).status, "idle");
  assert.equal(resolveTypeaheadViewState(true, "|lak", null).status, "loading");

  const sampleDish = { id: "dish-1", name: "Laksa" } as unknown as CatalogRawDishCard;
  const answer = {
    query: "|lak",
    matches: {
      status: "ready" as const,
      dishes: [sampleDish],
      stalls: [],
    },
  };

  assert.equal(resolveTypeaheadViewState(true, "|lak", answer).status, "ready");
  assert.equal(resolveTypeaheadViewState(true, "|laksa", answer).status, "refining");
  assert.equal(resolveTypeaheadViewState(true, "|chicken", answer).status, "loading");
});

test("buildTypeaheadMatchesFromPages caps dish and stall counts and preserves releaseId", () => {
  const dishes = Array.from({ length: 5 }, (_, i) => ({ id: `d-${i}` }) as CatalogRawDishCard);
  const stalls = Array.from({ length: 4 }, (_, i) => ({ id: `s-${i}` }) as CatalogRawVenueCard);

  const built = buildTypeaheadMatchesFromPages(
    { items: dishes, releaseId: "rel-1" },
    { items: stalls },
  );
  assert.equal(built.status, "ready");
  assert.equal(built.dishes.length, TYPEAHEAD_DISH_LIMIT);
  assert.equal(built.stalls.length, TYPEAHEAD_STALL_LIMIT);
  assert.equal(built.releaseId, "rel-1");

  const withoutRelease = buildTypeaheadMatchesFromPages(
    { items: [], releaseId: "" },
    { items: [] },
  );
  assert.equal(withoutRelease.releaseId, undefined);
});
