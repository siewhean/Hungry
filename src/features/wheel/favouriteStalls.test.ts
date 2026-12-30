import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { getHungryService } from "@/lib/services/serviceProvider";
import type { VenueSummary } from "@/types/domain";
import { loadFavouriteStalls } from "./favouriteStalls";

const { discovery } = getHungryService();
const originals = {
  getSavedDishCards: discovery.getSavedDishCards,
  getVenuesByIds: discovery.getVenuesByIds,
};
afterEach(() => Object.assign(discovery, originals));

test("loadFavouriteStalls lists each stall once, in the order of the dishes, with one read each", async () => {
  const reads: string[][] = [];
  discovery.getSavedDishCards = async (ids) => {
    reads.push(ids);
    return [
      { id: "d3", name: "Satay", venueId: "gone" },
      { id: "d2", name: "Mee pok", venueId: "v1", imageUrl: "https://img/d2.jpg" },
      { id: "d1", name: "Laksa", venueId: "v2" },
      { id: "d4", name: "Teh", venueId: "v2", imageUrl: "https://img/d4.jpg" },
    ];
  };
  discovery.getVenuesByIds = async (ids) => {
    reads.push(ids);
    return ["v1", "v2"].map((id) => ({ id, name: `Stall ${id}` }) as VenueSummary);
  };
  const stalls = await loadFavouriteStalls(["d1", "d2", "d3", "d4", "missing"]);
  assert.deepEqual(
    stalls.map((stall) => [stall.venue.id, stall.hero.name, stall.hero.imageUrl]),
    [
      ["v2", "Laksa", ""],
      ["v1", "Mee pok", "https://img/d2.jpg"],
    ],
  );
  assert.deepEqual(reads, [
    ["d1", "d2", "d3", "d4", "missing"],
    ["v2", "v1", "gone"],
  ]);
});

test("loadFavouriteStalls reads nothing without saved dishes, and passes a failed read on", async () => {
  discovery.getSavedDishCards = async () => {
    throw new Error("offline");
  };
  assert.deepEqual(await loadFavouriteStalls([]), []);
  await assert.rejects(loadFavouriteStalls(["d1"]), /offline/);
});
