import assert from "node:assert/strict";
import test from "node:test";

import {
  selectHomeEngagementCard,
  type HomeEngagementInputs,
} from "@/features/discover/homeEngagementPriority";
import {
  ACT3_CURATED_CUISINE_RAILS,
  buildInterleavedHomeFeed,
  buildInterleavedMallFeed,
  type BuildInterleavedHomeFeedInput,
} from "@/features/discover/homeFeedInterleaver";
import type { StallSpotlightItem } from "@/features/discover/stallSpotlight";
import type { FeaturedFeedEntry } from "@/features/discover/useInfiniteFeaturedStalls";

function makeFeaturedEntries(count: number): FeaturedFeedEntry[] {
  return Array.from({ length: count }, (_, idx) => ({
    item: {
      id: `spot-${idx + 1}`,
      venue: { id: `spot-${idx + 1}`, name: `Stall ${idx + 1}` } as StallSpotlightItem["venue"],
      heroImageUrl: `https://cdn.example.com/${idx + 1}.jpg`,
      heroDish: { id: `d-${idx + 1}`, name: `Dish ${idx + 1}` } as StallSpotlightItem["heroDish"],
      stripDishes: [],
      photoDishCount: 6,
      reviewCount: 20,
      locationLabel: "Jurong West · 200 m",
      kickerLabel: "Hawker",
    },
    distanceBanner: idx === 10 ? "More featured stalls · 3–6 km" : undefined,
  }));
}

function baseInput(
  overrides: Partial<BuildInterleavedHomeFeedInput> = {},
): BuildInterleavedHomeFeedInput {
  return {
    hasTopPicksSection: true,
    topPicksVisible: true,
    hasFoodStyles: true,
    hasDailyCrave: false,
    hasDietaryNearby: false,
    hasNearYou: true,
    hasMealFallback: true,
    hasBudget: true,
    hasTopRated: true,
    hasLateNight: true,
    isLateNightHour: false,
    hasSimilar: true,
    hasTrending: true,
    hasAreaStalls: true,
    hasDirectories: true,
    hasWorthTheTrip: true,
    hasNetworkPicks: true,
    hasEngagementCard: true,
    categorySectionIds: ["spicy", "rich"],
    featuredEntries: makeFeaturedEntries(18),
    featuredLoading: false,
    activeCuisineRailIds: ACT3_CURATED_CUISINE_RAILS.slice(0, 2).map((d) => d.id),
    ...overrides,
  };
}

test("Act 1 promotes Top 3 Picks to Slot 1 and suppresses duplicate meal fallback", () => {
  const blocks = buildInterleavedHomeFeed(baseInput());
  assert.equal(blocks[0]?.kind, "top_picks");
  assert.equal(blocks[1]?.kind, "food_styles");
  assert.equal(blocks[2]?.kind, "featured_stall");
  assert.ok(blocks.some((b) => b.id === "featured:spot-1"));
  assert.equal(
    blocks.some((b) => b.id === "rail:mealFallback"),
    false,
  );
  // Only the very first featured stall emits the section header.
  const headers = blocks.filter((b) => b.kind === "featured_stall" && b.showSectionHeader);
  assert.equal(headers.length, 1);
  assert.equal(headers[0]?.id, "featured:spot-1");
});

test("meal fallback renders when Top 3 is not visible and nearYou is absent", () => {
  const blocks = buildInterleavedHomeFeed(
    baseInput({ topPicksVisible: false, hasNearYou: false, hasMealFallback: true }),
  );
  assert.ok(blocks.some((b) => b.id === "rail:mealFallback"));
});

test("Act 2 interleaves 1-2 rails with 1-2 Featured Stalls and at most 1 engagement slot", () => {
  const blocks = buildInterleavedHomeFeed(baseInput());
  const ids = blocks.map((b) => b.id);
  assert.deepEqual(ids.slice(0, 14), [
    "slot:top_picks",
    "slot:food_styles",
    "featured:spot-1",
    "rail:nearYou",
    "rail:budget",
    "featured:spot-2",
    "featured:spot-3",
    "rail:area_stalls",
    "rail:topRated",
    "featured:spot-4",
    "rail:similar",
    "slot:engagement",
    "featured:spot-5",
    "featured:spot-6",
  ]);
  assert.equal(blocks.filter((b) => b.kind === "engagement_slot").length, 1);
});

test("Act 3 repeats 1 endless rail followed by 3 Featured Stalls with zero duplicates", () => {
  const blocks = buildInterleavedHomeFeed(baseInput());
  const ids = blocks.map((b) => b.id);
  assert.deepEqual(ids.slice(14, 22), [
    "rail:trending",
    "featured:spot-7",
    "featured:spot-8",
    "featured:spot-9",
    "rail:lateNight",
    "featured:spot-10",
    "featured:spot-11",
    "featured:spot-12",
  ]);
  const featuredIds = blocks.filter((b) => b.kind === "featured_stall").map((b) => b.entry.item.id);
  assert.equal(featuredIds.length, 18);
  assert.equal(new Set(featuredIds).size, 18);
});

test("clock-aware Slot 8 promotes Late Night Eats during late-night hours", () => {
  const blocks = buildInterleavedHomeFeed(baseInput({ isLateNightHour: true }));
  const ids = blocks.map((b) => b.id);
  assert.equal(ids[8], "rail:lateNight");
  assert.ok(ids.indexOf("rail:topRated") > ids.indexOf("featured:spot-6"));
});

test("sparse Featured counts (0, 1, 2, 5) produce zero gaps or duplicate IDs", () => {
  for (const count of [0, 1, 2, 5]) {
    const blocks = buildInterleavedHomeFeed(
      baseInput({ featuredEntries: makeFeaturedEntries(count), featuredLoading: false }),
    );
    const feat = blocks.filter((b) => b.kind === "featured_stall");
    assert.equal(feat.length, count);
    assert.equal(
      blocks.some((b) => b.kind === "featured_skeleton"),
      false,
    );
  }
  const loadingBlocks = buildInterleavedHomeFeed(
    baseInput({ featuredEntries: [], featuredLoading: true }),
  );
  assert.ok(loadingBlocks.some((b) => b.kind === "featured_skeleton"));
});

test("Mall mode interleaves Featured Stalls around For You, What's Here, and More Near", () => {
  const blocks = buildInterleavedMallFeed({
    hasTopPicksSection: true,
    hasForYou: true,
    hasDietaryNearby: false,
    hasWhatsHere: true,
    hasMallAround: true,
    hasTrending: true,
    hasEngagementCard: true,
    featuredEntries: makeFeaturedEntries(5),
    featuredLoading: false,
  });
  assert.deepEqual(
    blocks.map((b) => b.id),
    [
      "slot:top_picks",
      "mall:for_you",
      "featured:spot-1",
      "mall:whats_here",
      "featured:spot-2",
      "featured:spot-3",
      "mall:around",
      "rail:trending",
      "slot:engagement",
      "featured:spot-4",
      "featured:spot-5",
    ],
  );
});

test("selectHomeEngagementCard returns at most one highest-priority card", () => {
  const base: HomeEngagementInputs = {
    hasDiscoverContent: true,
    isSignedIn: true,
    hasAnyDish: true,
    hasTasteProfile: false,
    passportEnabled: true,
    hasWelcomeBack: true,
    hasMealPicksOffer: true,
    hasWeeklyRecap: true,
  };
  assert.equal(selectHomeEngagementCard(base), "taste_quiz");
  assert.equal(selectHomeEngagementCard({ ...base, hasTasteProfile: true }), "next_stamp");
  assert.equal(
    selectHomeEngagementCard({ ...base, hasTasteProfile: true, passportEnabled: false }),
    "weekly_recap",
  );
  assert.equal(
    selectHomeEngagementCard({
      ...base,
      hasTasteProfile: true,
      passportEnabled: false,
      hasWeeklyRecap: false,
    }),
    "welcome_back",
  );
  assert.equal(selectHomeEngagementCard({ ...base, hasDiscoverContent: false }), null);
});

test("Nearby and the meal rail coexist when Top 3 has no visible picks", () => {
  const blocks = buildInterleavedHomeFeed(baseInput({ topPicksVisible: false, hasNearYou: true }));
  assert.equal(blocks.filter((b) => b.id === "rail:nearYou").length, 1);
  assert.equal(blocks.filter((b) => b.id === "rail:mealFallback").length, 1);
});
