import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import {
  emptyFillLine,
  fillNeedsLocation,
  loadSavedWheelStalls,
  loadWheelFill,
  WHEEL_FILLS,
  wheelFillLine,
} from "@/features/wheel/fill";
import { readSavedStallIds } from "@/features/wheel/savedStallIds";
import { getHungryService, setMockServiceProvider } from "@/lib/services/serviceProvider";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import type { VenueSummary } from "@/types/domain";

setMockServiceProvider();
const discovery = getHungryService().discovery;
const original = { ...discovery };
const reads: string[][] = [];

const venue = (id: string, extra: Partial<VenueSummary> = {}) =>
  ({
    id,
    name: `Venue ${id}`,
    buildingId: `b-${id}`,
    buildingName: "Maxwell",
    isOpen: true,
    operatingHours: "Open 24 hours",
    ...extra,
  }) as VenueSummary;

beforeEach(() => {
  reads.length = 0;
  discovery.getVenuesByIds = async (ids) => {
    reads.push(ids);
    return ids.map((id) => venue(id));
  };
  discovery.getSavedDishCards = async (ids) =>
    ids.map((id) => ({ id, name: id, venueId: `of-${id}`, imageUrl: `https://img/${id}.jpg` }));
});
afterEach(() => {
  Object.assign(discovery, original);
});

const base = {
  origin: undefined,
  dietaryFlags: [],
  tasteVector: {} as never,
  savedStallIds: ["s1"],
  savedDishIds: ["d1", "d2"],
};

test("only the saved fill works without a location", async () => {
  assert.deepEqual(
    WHEEL_FILLS.filter(({ id }) => !fillNeedsLocation(id)).map(({ id }) => id),
    ["saved"],
  );
  assert.deepEqual(await loadWheelFill("near", base), []);
  assert.equal(reads.length, 0);
});

test("the saved fill joins saved stalls and the stalls of saved dishes, each once", async () => {
  discovery.getSavedDishCards = async () => [
    { id: "d1", name: "Laksa", venueId: "s1", imageUrl: "https://img/laksa.jpg" },
    { id: "d2", name: "Satay", venueId: "s2" },
  ];
  const stalls = await loadSavedWheelStalls({ stallIds: ["s1"], dishIds: ["d1", "d2"] });
  assert.deepEqual(
    stalls.map(({ venue: stall, imageUrl }) => [stall.id, imageUrl]),
    [
      ["s1", "https://img/laksa.jpg"],
      ["s2", ""],
    ],
  );
});

test("the saved fill puts open stalls first, nearest first when the diner's place is known", async () => {
  discovery.getSavedDishCards = async () => [];
  const at = (latitude: number) => ({ latitude, longitude: 103.8 });
  discovery.getVenuesByIds = async () => [
    venue("shut", { ...at(1.3), closedUntil: "2099-01-01T00:00:00Z" }),
    venue("far", at(1.4)),
    venue("near", at(1.301)),
  ];
  const picks = await loadWheelFill("saved", {
    ...base,
    origin: { latitude: 1.3, longitude: 103.8 },
    savedStallIds: ["shut", "far", "near"],
  });
  assert.deepEqual(
    picks.map((pick) => pick.venueId),
    ["near", "far"],
  );
});

test("the line above the wheel says what is on it", () => {
  const line = (options: Partial<Parameters<typeof wheelFillLine>[0]>) =>
    wheelFillLine({ fill: "near", total: 6, soon: 0, handAdded: 0, ...options });
  assert.equal(line({}), "6 open stalls near you");
  assert.equal(line({ fill: "noodles", total: 2 }), "2 open noodle stalls near you");
  assert.equal(line({ fill: "saved", total: 3 }), "3 open stalls from your saves");
  assert.equal(line({ total: 4, soon: 3 }), "1 open stall near you, 3 open soon");
  assert.equal(line({ total: 3, soon: 3 }), "3 stalls near you that open soon");
  assert.equal(line({ handAdded: 1 }), "6 stalls on the wheel");
  assert.equal(line({ fill: null, total: 2 }), "2 stalls on the wheel");
  assert.equal(line({ total: 1 }), "Add one more stall to spin");
  assert.match(emptyFillLine("saved"), /no saved stalls yet/);
  assert.match(emptyFillLine("rice"), /No rice stalls near you are open/);
});

test("saved stalls are read newest save first, and a stall un-saved since is left out", async () => {
  const at = (stallId: string, isSaved: boolean, savedAt: string) =>
    ({ stallId, isSaved, savedAt }) as never;
  useStallInteractionStore.setState({
    isLoaded: true,
    interactions: {
      a: at("a", true, "2026-12-01"),
      b: at("b", false, "2026-12-20"),
      c: at("c", true, "2026-12-10"),
    },
  });
  assert.deepEqual(await readSavedStallIds(), ["c", "a"]);
});
