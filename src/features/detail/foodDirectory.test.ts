import assert from "node:assert/strict";
import test from "node:test";

import type { VenueSummary } from "@/types/domain";
import {
  directoryPopularityScore,
  extractDirectoryCuisines,
  filterDirectoryStalls,
  isFoodDirectoryVenue,
  sortDirectoryStalls,
} from "./foodDirectory";

function makeVenue(overrides: Partial<VenueSummary> & { id: string; name: string }): VenueSummary {
  return {
    buildingId: "bld-1",
    unitNumber: "",
    floor: "1",
    isOpen: true,
    topDishId: "",
    operatingHours: "",
    deliveryLinks: [],
    ...overrides,
  };
}

test("isFoodDirectoryVenue identifies cluster containers while preserving individual stalls with dishes", () => {
  assert.equal(isFoodDirectoryVenue(makeVenue({ id: "v1", name: "Kopitiam" }), 0), true);
  assert.equal(
    isFoodDirectoryVenue(makeVenue({ id: "v2", name: "Koufu @ Jurong Point" }), 0),
    true,
  );
  assert.equal(
    isFoodDirectoryVenue(makeVenue({ id: "v3", name: "Pioneer Food Directory" }), 5),
    true,
  );
  assert.equal(
    isFoodDirectoryVenue(makeVenue({ id: "v4", name: "Broadway Eating House" }), 0),
    true,
  );
  assert.equal(
    isFoodDirectoryVenue(makeVenue({ id: "v5", name: "Ah Seng Hokkien Mee" }), 0),
    false,
  );
  assert.equal(isFoodDirectoryVenue(makeVenue({ id: "v6", name: "Kopitiam" }), 8), false);
});

test("filterDirectoryStalls excludes self and other container-only rows", () => {
  const self = makeVenue({ id: "dir-1", name: "Kopitiam" });
  const otherDir = makeVenue({ id: "dir-2", name: "Koufu" });
  const stallA = makeVenue({ id: "s1", name: "Amigo's Western", topDishId: "d1" });
  const stallB = makeVenue({ id: "s2", name: "Kimly Mixed Rice" });

  const filtered = filterDirectoryStalls([self, otherDir, stallA, stallB], "dir-1");
  assert.deepEqual(
    filtered.map((s) => s.id),
    ["s1", "s2"],
  );
});

test("sortDirectoryStalls supports popular, highest_rated, most_reviewed, and az", () => {
  const s1 = makeVenue({
    id: "s1",
    name: "Zesty Laksa",
    googleRating: 4.8,
    googleReviewCount: 40,
  });
  const s2 = makeVenue({
    id: "s2",
    name: "Ah Tan Chicken Rice",
    googleRating: 4.5,
    googleReviewCount: 500,
    topDishId: "d2",
    logoUrl: "https://example.com/logo.png",
  });
  const s3 = makeVenue({
    id: "s3",
    name: "Boon Lay Satay",
    googleRating: 4.2,
    googleReviewCount: 120,
  });

  assert.equal(sortDirectoryStalls([s1, s2, s3], "highest_rated")[0]?.id, "s1");
  assert.equal(sortDirectoryStalls([s1, s2, s3], "most_reviewed")[0]?.id, "s2");
  assert.equal(sortDirectoryStalls([s1, s2, s3], "popular")[0]?.id, "s2");
  assert.deepEqual(
    sortDirectoryStalls([s1, s2, s3], "az").map((s) => s.id),
    ["s2", "s3", "s1"],
  );
});

test("extractDirectoryCuisines orders tags by frequency and ignores internal food_directory tag", () => {
  const stalls = [
    makeVenue({ id: "s1", name: "A", cuisineTags: ["Western", "food_directory"] }),
    makeVenue({ id: "s2", name: "B", cuisineTags: ["Western", "Noodles"] }),
    makeVenue({ id: "s3", name: "C", cuisineTags: ["Chinese"] }),
  ];
  assert.deepEqual(extractDirectoryCuisines(stalls), ["Western", "Chinese", "Noodles"]);
});

test("equal ratings fall back to the review count, then the name; unrated stalls come last", () => {
  const stalls = [
    makeVenue({ id: "none", name: "No Rating" }),
    makeVenue({ id: "none2", name: "Another Without" }),
    makeVenue({ id: "b", name: "Bee Hoon", googleRating: 4.5, googleReviewCount: 20 }),
    makeVenue({ id: "a", name: "Ayam Penyet", googleRating: 4.5, googleReviewCount: 20 }),
    makeVenue({ id: "c", name: "Curry Puff", googleRating: 4.5, googleReviewCount: 90 }),
    makeVenue({ id: "d", name: "Duck Rice", googleRating: 4.9, googleReviewCount: 20 }),
  ];
  const ids = (mode: Parameters<typeof sortDirectoryStalls>[1]) =>
    sortDirectoryStalls(stalls, mode).map((stall) => stall.id);
  assert.deepEqual(ids("highest_rated"), ["d", "c", "a", "b", "none2", "none"]);
  assert.deepEqual(ids("most_reviewed"), ["c", "d", "a", "b", "none2", "none"]);
  assert.deepEqual(ids("popular").slice(-2), ["none2", "none"]);
});

test("popularity counts saves up to a limit, and a stall open now, with photos or a menu", () => {
  const base = makeVenue({ id: "x", name: "X" });
  const score = (over: Partial<VenueSummary>) => directoryPopularityScore({ ...base, ...over });
  assert.equal(score({}), 0);
  assert.ok(score({ savedCount: 4 }) > score({ savedCount: 2 }));
  assert.equal(score({ savedCount: 100 }), score({ savedCount: 1000 }));
  assert.ok(score({ operatingHours: "Mon-Sun 24 hours" }) > score({}));
  assert.ok(score({ logoUrl: "l", imageUrl: "i" }) > score({ logoUrl: "l" }));
  assert.ok(score({ topDishId: "d" }) > 0);
});

test("a stall named after its food court is not the food court, and a tag alone marks one", () => {
  assert.equal(isFoodDirectoryVenue(undefined), false);
  assert.equal(isFoodDirectoryVenue(makeVenue({ id: "1", name: "Bugis Food Court" })), true);
  assert.equal(
    isFoodDirectoryVenue(makeVenue({ id: "2", name: "Encik Tan - Bugis Food Court" })),
    false,
  );
  assert.equal(
    isFoodDirectoryVenue(makeVenue({ id: "3", name: "Mala (Bugis Food Court)" })),
    false,
  );
  assert.equal(
    isFoodDirectoryVenue(makeVenue({ id: "4", name: "Level 3", cuisineTags: ["Food_Directory"] })),
    true,
  );
});

test("cuisines are listed most common first, then by name, without blanks or the directory tag", () => {
  const stalls = [
    makeVenue({ id: "1", name: "A", cuisineTags: ["thai", " ", "food_directory"] }),
    makeVenue({ id: "2", name: "B", cuisineTags: ["malay", "indian"] }),
    makeVenue({ id: "3", name: "C", cuisineTags: ["malay"] }),
    makeVenue({ id: "4", name: "D" }),
  ];
  assert.deepEqual(extractDirectoryCuisines(stalls), ["malay", "indian", "thai"]);
  assert.deepEqual(extractDirectoryCuisines(stalls, 1), ["malay"]);
});
