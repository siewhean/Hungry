import assert from "node:assert/strict";
import test from "node:test";

import type { VenueSummary } from "@/types/domain";
import {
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
