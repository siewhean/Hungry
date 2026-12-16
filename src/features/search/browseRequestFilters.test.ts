// Every Search filter, one by one and combined, mapped onto the catalog request
// (buildBrowseRequest). Open now is a client filter and is covered in openNowFilter.test.ts.

import assert from "node:assert/strict";
import test from "node:test";

import {
  BROWSE_FILTER_IDS,
  BROWSE_RADIUS_METERS,
  BROWSE_SORT_OPTIONS,
  buildBrowseRequest,
  parseFilterIds,
  toggleFilterId,
  type BrowseFilterId,
} from "@/features/search/browseGrid";
import { FOOD_GROUP_NAMES, foodTypesInGroup } from "@/features/search/foodTypeGroups";

const coordinate = { latitude: 1.3, longitude: 103.8 };
const base = { query: "", filters: [] as BrowseFilterId[], sort: "relevance" as const, coordinate };

test("no filters sends no filter params", () => {
  const request = buildBrowseRequest(base);
  assert.deepEqual(request.dietaryFlags, []);
  assert.deepEqual(request.cuisineTags, []);
  assert.deepEqual(request.foodKeywords, []);
  assert.equal(request.maxPrice, undefined);
  assert.equal(request.buildingId, undefined);
  assert.equal(request.radiusMeters, BROWSE_RADIUS_METERS);
});

test("each chip reaches the request param it stands for", () => {
  const expected: Record<BrowseFilterId, (r: ReturnType<typeof buildBrowseRequest>) => void> = {
    "Under S$6": (r) => assert.equal(r.maxPrice, 6),
    Halal: (r) => assert.deepEqual(r.dietaryFlags, ["halal"]),
    Vegetarian: (r) => assert.deepEqual(r.dietaryFlags, ["vegetarian"]),
    Vegan: (r) => assert.deepEqual(r.dietaryFlags, ["vegan"]),
    Japanese: (r) => assert.deepEqual(r.cuisineTags, ["japanese"]),
    Western: (r) => assert.deepEqual(r.cuisineTags, ["western"]),
    Noodles: (r) => assert.ok(r.foodKeywords?.includes("noodle") && r.foodKeywords.includes("mee")),
    Rice: (r) => assert.ok(r.foodKeywords?.includes("rice") && r.foodKeywords.includes("nasi")),
  };
  for (const id of BROWSE_FILTER_IDS) {
    const request = buildBrowseRequest({ ...base, filters: [id] });
    expected[id](request);
    // A chip never leaks into another param.
    if (id !== "Under S$6") assert.equal(request.maxPrice, undefined, id);
  }
});

test("every food group and food type is sent as a food keyword", () => {
  for (const group of FOOD_GROUP_NAMES) {
    assert.deepEqual(buildBrowseRequest({ ...base, foodTypes: [group] }).foodKeywords, [group]);
    for (const type of foodTypesInGroup(group)) {
      assert.deepEqual(buildBrowseRequest({ ...base, foodTypes: [type] }).foodKeywords, [type]);
    }
  }
  // A type the release offers that is not in the hand-kept list still goes through.
  assert.deepEqual(buildBrowseRequest({ ...base, foodTypes: ["Brand New Type"] }).foodKeywords, [
    "Brand New Type",
  ]);
});

test("chips combine: dietary flags add up, the lowest price cap wins, keywords join", () => {
  const request = buildBrowseRequest({
    ...base,
    filters: ["Halal", "Vegetarian", "Vegan", "Under S$6", "Western", "Noodles"],
    foodTypes: ["Laksa", "Drinks"],
    parsed: { dietary: ["pork_free", "halal"], maxPrice: 4 },
  });
  assert.deepEqual(request.dietaryFlags, ["pork_free", "halal", "vegetarian", "vegan"]);
  assert.equal(request.maxPrice, 4);
  assert.deepEqual(request.cuisineTags, ["western"]);
  assert.ok(request.foodKeywords?.includes("noodle"));
  assert.ok(request.foodKeywords?.includes("Laksa"));
  assert.ok(request.foodKeywords?.includes("Drinks"));
});

test("every sort reaches the request; Best match needs text or a place", () => {
  for (const { id } of BROWSE_SORT_OPTIONS) {
    const withText = buildBrowseRequest({ ...base, query: "laksa", sort: id });
    assert.equal(withText.sort, id);
  }
  assert.equal(buildBrowseRequest(base).sort, "nearby");
  assert.equal(buildBrowseRequest({ ...base, buildingId: "maxwell" }).sort, "quality");
  assert.equal(buildBrowseRequest({ ...base, sort: "price" }).sort, "price");
});

test("distance: browsing is within 3 km, text or a place searches everywhere", () => {
  assert.equal(buildBrowseRequest(base).radiusMeters, BROWSE_RADIUS_METERS);
  assert.equal(buildBrowseRequest({ ...base, query: "laksa" }).radiusMeters, undefined);
  const inPlace = buildBrowseRequest({ ...base, buildingId: "maxwell" });
  assert.equal(inPlace.radiusMeters, undefined);
  assert.equal(inPlace.buildingId, "maxwell");
});

test("filters stay on the next page and with a new query", () => {
  const filters: BrowseFilterId[] = ["Vegan", "Under S$6", "Rice"];
  const first = buildBrowseRequest({ ...base, query: "curry", filters, foodTypes: ["Laksa"] });
  const next = buildBrowseRequest({
    ...base,
    query: "curry",
    filters,
    foodTypes: ["Laksa"],
    cursor: "c2",
    releaseId: "rel-1",
  });
  const newQuery = buildBrowseRequest({ ...base, query: "mee", filters, foodTypes: ["Laksa"] });
  for (const request of [next, newQuery]) {
    assert.deepEqual(request.dietaryFlags, first.dietaryFlags);
    assert.equal(request.maxPrice, first.maxPrice);
    assert.deepEqual(request.foodKeywords, first.foodKeywords);
    assert.deepEqual(request.cuisineTags, first.cuisineTags);
  }
  assert.equal(next.cursor, "c2");
  assert.equal(next.releaseId, "rel-1");
});

test("chip ids parse from links, toggle on and off, and All clears them", () => {
  assert.deepEqual(parseFilterIds("halal,vegan, Under S$6,Local"), ["Halal", "Vegan", "Under S$6"]);
  let selected = toggleFilterId([], "Vegetarian");
  assert.deepEqual(selected, ["Vegetarian"]);
  selected = toggleFilterId(selected, "Rice");
  assert.deepEqual(selected, ["Vegetarian", "Rice"]);
  assert.deepEqual(toggleFilterId(selected, "Vegetarian"), ["Rice"]);
  assert.deepEqual(toggleFilterId(selected, "All"), []);
  assert.deepEqual(toggleFilterId(selected, "Spicy"), selected);
});
