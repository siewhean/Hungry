import assert from "node:assert/strict";
import test, { mock } from "node:test";

import type { DishDetail, VenueSummary } from "@/types/domain";
import {
  compareHomeStalls,
  getShortOpenLabel,
  getStallRowOpenLabel,
  isStallClosed,
  isUnprovenStall,
  isVenueOpenNow,
} from "./homeStalls";

const OPEN_ALWAYS = "Mon-Sun 24 hours";

function venue(overrides: Partial<VenueSummary> = {}): VenueSummary {
  return {
    id: "v",
    buildingId: "b",
    name: "Stall",
    unitNumber: "",
    floor: "",
    isOpen: true,
    topDishId: "",
    operatingHours: OPEN_ALWAYS,
    deliveryLinks: [],
    ...overrides,
  };
}

function dish(rating: number, reviewCount: number, distanceMeters = 0): DishDetail {
  return { rating, reviewCount, distanceMeters } as DishDetail;
}

test("a closed stall reads just 'Closed', never 'Closed · Closed for today'", () => {
  // Closed all day: the detail depends on the clock ("Opens 12am tomorrow" or none), never a repeat.
  // The hours open for one minute a day, so pin the clock to midday Singapore time.
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T04:00:00.000Z") });
  let label: string | undefined;
  try {
    label = getStallRowOpenLabel(venue({ operatingHours: "Mon-Sun 00:00-00:01" }));
  } finally {
    mock.timers.reset();
  }
  assert.match(label ?? "", /^Closed/);
  assert.doesNotMatch(label ?? "", /Closed · Closed/);
  assert.equal(
    getStallRowOpenLabel(venue({ isOpen: false, closureNotice: "Closed for renovation" })),
    "Closed",
  );
});

test("a false stored flag with no closure notice is stale: the hours decide, as on the stall page", () => {
  assert.equal(getStallRowOpenLabel(venue({ isOpen: false })), "Open 24 hours");
  assert.equal(isStallClosed(venue({ isOpen: false })), false);
  assert.equal(
    isStallClosed(venue({ isOpen: false, closureNotice: "Closed for renovation" })),
    true,
  );
});

test("an open stall keeps its detail and unknown hours say nothing", () => {
  assert.equal(getStallRowOpenLabel(venue()), "Open 24 hours");
  assert.equal(getStallRowOpenLabel(venue({ operatingHours: "" })), undefined);
});

test("isStallClosed is true only for a closed stall", () => {
  assert.equal(
    isStallClosed(venue({ isOpen: false, closureNotice: "Closed for renovation" })),
    true,
  );
  assert.equal(isStallClosed(venue()), false);
  assert.equal(isStallClosed(venue({ operatingHours: "" })), false);
});

test("stalls sort open first, then with a menu, then nearest, then best rated", () => {
  const closedNear = {
    venue: venue({ id: "closedNear", isOpen: false, closureNotice: "Closed", distanceMeters: 10 }),
  };
  const openFar = { venue: venue({ id: "openFar", distanceMeters: 900 }) };
  const openNear = { venue: venue({ id: "openNear", distanceMeters: 50 }) };
  const openFarWithMenu = {
    venue: venue({ id: "openFarWithMenu", distanceMeters: 2000 }),
    topDish: dish(4, 3),
  };
  const sameDistanceBetter = {
    venue: venue({ id: "better", distanceMeters: 300 }),
    topDish: dish(4.8, 20),
  };
  const sameDistanceWorse = {
    venue: venue({ id: "worse", distanceMeters: 300 }),
    topDish: dish(3.1, 2),
  };
  const sorted = [
    closedNear,
    openFar,
    sameDistanceWorse,
    openNear,
    openFarWithMenu,
    sameDistanceBetter,
  ].sort(compareHomeStalls);
  assert.deepEqual(
    sorted.map((card) => card.venue.id),
    ["better", "worse", "openFarWithMenu", "openNear", "openFar", "closedNear"],
  );
});

test("a stall without a distance sorts after one with a distance", () => {
  const unknown = { venue: venue({ id: "unknown" }) };
  const known = { venue: venue({ id: "known", distanceMeters: 5000 }) };
  assert.deepEqual(
    [unknown, known].sort(compareHomeStalls).map((card) => card.venue.id),
    ["known", "unknown"],
  );
});

test("stalls too far apart to score differently still sort nearest first", () => {
  const farther = { venue: venue({ id: "farther", distanceMeters: 9_000_000 }) };
  const far = { venue: venue({ id: "far", distanceMeters: 8_000_000 }) };
  assert.deepEqual(
    [farther, far].sort(compareHomeStalls).map((card) => card.venue.id),
    ["far", "farther"],
  );
});

// ─── Merchant round four: a paused stall is closed on Home too ──────────────

test("a paused stall reads Closed on Home even when its hours say open", () => {
  const reopens = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const paused = venue({ closedUntil: reopens });
  assert.match(getStallRowOpenLabel(paused) ?? "", /^Closed · Reopens /);
  assert.equal(isStallClosed(paused), true);
  assert.equal(isStallClosed(venue()), false);
});

test("a closure that has passed no longer closes the stall", () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  assert.equal(isStallClosed(venue({ closedUntil: past })), false);
  assert.equal(getStallRowOpenLabel(venue({ closedUntil: past })), "Open 24 hours");
});

test("a paused stall sorts below open stalls", () => {
  const reopens = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const open = { venue: venue({ id: "open" }), topDish: dish(3, 1, 900) };
  const paused = { venue: venue({ id: "paused", closedUntil: reopens }), topDish: dish(5, 99, 10) };
  assert.ok(compareHomeStalls(open, paused) < 0);
  assert.ok(compareHomeStalls(paused, open) > 0);
});

test("at a similar distance a well-reviewed stall comes before a poorly reviewed one", () => {
  const good = { venue: venue({ id: "good" }), topDish: dish(4.7, 40, 100) };
  const poor = { venue: venue({ id: "poor" }), topDish: dish(2.5, 40, 90) };
  assert.ok(compareHomeStalls(good, poor) < 0);
});

test("a much nearer stall still beats a better-rated far one", () => {
  const near = { venue: venue({ id: "near" }), topDish: dish(4, 20, 30) };
  const far = { venue: venue({ id: "far" }), topDish: dish(4.9, 200, 1500) };
  assert.ok(compareHomeStalls(near, far) < 0);
});

test("a stall with few reviews is new, and one without a menu is not", () => {
  assert.equal(isUnprovenStall({ venue: venue(), topDish: dish(5, 1) }), true);
  assert.equal(isUnprovenStall({ venue: venue(), topDish: dish(4, 30) }), false);
  assert.equal(isUnprovenStall({ venue: venue() }), false);
});

test("Home reads the structured schedule before the listed hours, as the stall page does", () => {
  // The listed hours are a one-minute window (closed at nearly any time); the schedule is open all
  // day every day, so the stall reads open whatever the clock says.
  const allDay = [{ open: "00:00", close: "24:00" }];
  const openEveryDay = {
    weekly: {
      mon: allDay,
      tue: allDay,
      wed: allDay,
      thu: allDay,
      fri: allDay,
      sat: allDay,
      sun: allDay,
    },
  };
  const stall = venue({ operatingHours: "Mon-Sun 00:00-00:01", openingSchedule: openEveryDay });
  assert.equal(getStallRowOpenLabel(stall), "Open 24 hours");
  assert.equal(isStallClosed(stall), false);
});

test("stalls with the same score sort by distance, then by rating, and keep a stable pair", () => {
  // Past the decay floor every distance scores the same, so only the distance tie-break is left.
  const veryFar = { venue: venue({ id: "veryFar", distanceMeters: 1e15 }) };
  const unknownDistance = { venue: venue({ id: "unknownDistance" }) };
  assert.deepEqual(
    [unknownDistance, veryFar].sort(compareHomeStalls).map((card) => card.venue.id),
    ["veryFar", "unknownDistance"],
  );
  // Same distance and no menu on either: rating is the last tie-break and ties stay equal.
  const first = { venue: venue({ id: "first", distanceMeters: 200 }) };
  const second = { venue: venue({ id: "second", distanceMeters: 200 }) };
  assert.equal(compareHomeStalls(first, second), 0);
  assert.equal(compareHomeStalls(second, first), 0);
});

test("the short label says open, when it opens, or nothing when the hours cannot be read", () => {
  // Tuesday 1 Dec 2026, 10:00 in Singapore.
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-01T02:00:00Z") });
  try {
    assert.deepEqual(getShortOpenLabel(venue()), { text: "Open now", open: true });
    const later = getShortOpenLabel(venue({ operatingHours: "Mon-Sun 17:00-22:00" }));
    assert.equal(later?.open, false);
    assert.match(later?.text ?? "", /^Opens 5\s?pm/i);
    assert.equal(getShortOpenLabel(venue({ operatingHours: "" })), undefined);
  } finally {
    mock.timers.reset();
  }
});

test("isVenueOpenNow returns true when unverified or open, and false when closed", () => {
  const noonSgt = new Date("2026-12-01T04:00:00Z");
  assert.equal(
    isVenueOpenNow(venue({ availabilityUnverified: true, isOpen: false }), noonSgt),
    true,
  );
  assert.equal(isVenueOpenNow(venue({ operatingHours: OPEN_ALWAYS, isOpen: true }), noonSgt), true);
  assert.equal(
    isVenueOpenNow(venue({ operatingHours: "Mon-Sun 17:00-22:00", isOpen: false }), noonSgt),
    false,
  );
});
