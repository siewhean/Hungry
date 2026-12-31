import type { FeaturedFeedEntry } from "@/features/discover/useInfiniteFeaturedStalls";

export type HomeDishRailId =
  | "dietaryNearby"
  | "nearYou"
  | "mealFallback"
  | "budget"
  | "topRated"
  | "lateNight"
  | "similar"
  | "trending"
  | `cuisine:${string}`;

export interface CuratedCuisineRailDef {
  id: string;
  title: string;
  keywords: readonly string[];
}

export const ACT3_CURATED_CUISINE_RAILS: readonly CuratedCuisineRailDef[] = [
  {
    id: "noodles_soup",
    title: "Noodles & soup",
    keywords: ["noodle", "laksa", "ramen", "mee", "ban mian", "pho"],
  },
  {
    id: "rice_bowls",
    title: "Rice bowls",
    keywords: ["rice", "briyani", "biryani", "donburi", "claypot", "porridge"],
  },
  {
    id: "grill_roast",
    title: "Grill & roast",
    keywords: ["char siew", "roast", "satay", "grill", "bbq", "yakitori"],
  },
  {
    id: "indian_malay",
    title: "Indian & Malay spices",
    keywords: ["curry", "prata", "rendang", "nasi", "masala", "thosai"],
  },
  {
    id: "comfort_soups",
    title: "Comfort soups",
    keywords: ["soup", "fish soup", "bak kut teh", "yong tau foo", "herbal"],
  },
  {
    id: "desserts_bakes",
    title: "Desserts & bakes",
    keywords: ["dessert", "cake", "tart", "waffle", "toast", "bakery"],
  },
];

export type HomeFeedBlock =
  | { id: string; kind: "search_bar" }
  | { id: string; kind: "page_intro" }
  | { id: string; kind: "top_picks" }
  | { id: string; kind: "food_styles" }
  | { id: string; kind: "daily_crave" }
  | {
      id: string;
      kind: "featured_stall";
      entry: FeaturedFeedEntry;
      showSectionHeader?: boolean;
      distanceBanner?: string;
    }
  | { id: string; kind: "featured_skeleton" }
  | { id: string; kind: "dish_rail"; railId: HomeDishRailId }
  | { id: string; kind: "area_stalls_rail" }
  | { id: string; kind: "category_stall_rail"; sectionId: string }
  | { id: string; kind: "directories_rail" }
  | { id: string; kind: "worth_the_trip_rail" }
  | { id: string; kind: "network_picks" }
  | { id: string; kind: "engagement_slot" }
  | { id: string; kind: "mall_for_you" }
  | { id: string; kind: "mall_whats_here" }
  | { id: string; kind: "mall_around" };

export interface BuildInterleavedHomeFeedInput {
  hasTopPicksSection: boolean;
  topPicksVisible: boolean;
  hasFoodStyles: boolean;
  hasDailyCrave: boolean;
  hasDietaryNearby: boolean;
  hasNearYou: boolean;
  hasMealFallback: boolean;
  hasBudget: boolean;
  hasTopRated: boolean;
  hasLateNight: boolean;
  isLateNightHour: boolean;
  hasSimilar: boolean;
  hasTrending: boolean;
  hasAreaStalls: boolean;
  hasDirectories: boolean;
  hasWorthTheTrip: boolean;
  hasNetworkPicks: boolean;
  hasEngagementCard: boolean;
  categorySectionIds: readonly string[];
  featuredEntries: readonly FeaturedFeedEntry[];
  featuredLoading: boolean;
  /** Curated Act 3 cuisine rails unlocked so far (each backed by an endless dish stream). */
  activeCuisineRailIds: readonly string[];
}

/**
 * Pure 3-Act Home feed interleaver:
 * - Act 1 (Slots 1–2): Top 3 Picks -> Hawker Classics (compact endless row)
 * - Act 2 (Slots 3–12): 1–2 utility rails per 1–2 Featured Stalls + max 1 engagement card
 * - Act 3 (Slots 13+): Repeats 1 endless rail -> 3 Featured Stalls infinitely
 */
export function buildInterleavedHomeFeed(input: BuildInterleavedHomeFeedInput): HomeFeedBlock[] {
  const blocks: HomeFeedBlock[] = [];
  const seenFeatured = new Set<string>();
  const uniqueFeatured = input.featuredEntries.filter((entry) => {
    if (seenFeatured.has(entry.item.id)) return false;
    seenFeatured.add(entry.item.id);
    return true;
  });

  let featCursor = 0;
  let featuredHeaderEmitted = false;
  const pushFeatured = (count: number) => {
    for (let i = 0; i < count; i += 1) {
      if (featCursor >= uniqueFeatured.length) break;
      const entry = uniqueFeatured[featCursor];
      featCursor += 1;
      blocks.push({
        id: `featured:${entry.item.id}`,
        kind: "featured_stall",
        entry,
        showSectionHeader: !featuredHeaderEmitted,
        distanceBanner: entry.distanceBanner,
      });
      featuredHeaderEmitted = true;
    }
  };

  // ACT 1: Instant Decision (above the fold)
  if (input.hasTopPicksSection) {
    blocks.push({ id: "slot:top_picks", kind: "top_picks" });
  }
  if (input.hasDailyCrave) {
    blocks.push({ id: "slot:daily_crave", kind: "daily_crave" });
  }
  if (input.hasFoodStyles) {
    blocks.push({ id: "slot:food_styles", kind: "food_styles" });
  }

  // ACT 2: Curated Interleaved Feed (1–2 rails : 1–2 Featured Stalls)
  // Slot 3: Featured Stall #1 (or initial skeleton while first batch loads)
  if (uniqueFeatured.length > 0) {
    pushFeatured(1);
  } else if (input.featuredLoading) {
    blocks.push({ id: "slot:featured_skeleton", kind: "featured_skeleton" });
  }

  // Slot 4: Utility dish rail (dietary-first if chip active, else near you; meal fallback only when Top 3 hidden)
  if (input.hasDietaryNearby) {
    blocks.push({ id: "rail:dietaryNearby", kind: "dish_rail", railId: "dietaryNearby" });
  }
  if (input.hasNearYou) {
    blocks.push({ id: "rail:nearYou", kind: "dish_rail", railId: "nearYou" });
  } else if (!input.topPicksVisible && input.hasMealFallback) {
    blocks.push({ id: "rail:mealFallback", kind: "dish_rail", railId: "mealFallback" });
  }

  // Slot 5: Budget rail
  if (input.hasBudget) {
    blocks.push({ id: "rail:budget", kind: "dish_rail", railId: "budget" });
  }

  // Slot 6: Featured Stalls #2 & #3
  pushFeatured(2);

  // Slot 7: Stalls in <location>
  if (input.hasAreaStalls) {
    blocks.push({ id: "rail:area_stalls", kind: "area_stalls_rail" });
  }

  // Slot 8: Clock-aware high-signal rail (Top Rated daytime vs Late Night after 9pm)
  const slot8IsLateNight = input.isLateNightHour && input.hasLateNight;
  if (slot8IsLateNight) {
    blocks.push({ id: "rail:lateNight", kind: "dish_rail", railId: "lateNight" });
  } else if (input.hasTopRated) {
    blocks.push({ id: "rail:topRated", kind: "dish_rail", railId: "topRated" });
  }

  // Slot 9: Featured Stall #4
  pushFeatured(1);

  // Slot 10: Personal "More like <dish>" OR Food Directories
  const slot10UsedDirectories = !input.hasSimilar && input.hasDirectories;
  if (input.hasSimilar) {
    blocks.push({ id: "rail:similar", kind: "dish_rail", railId: "similar" });
  } else if (input.hasDirectories) {
    blocks.push({ id: "rail:directories", kind: "directories_rail" });
  }

  // Slot 11: Max 1 Priority Engagement Card
  if (input.hasEngagementCard) {
    blocks.push({ id: "slot:engagement", kind: "engagement_slot" });
  }

  // Slot 12: Featured Stalls #5 & #6
  pushFeatured(2);

  // ACT 3: Infinite Vertical Discovery Tail (1 Endless Rail -> 3 Featured Stalls)
  const act3Rails: HomeFeedBlock[] = [];

  // Cycle 1: Most Reviewed (endless horizontal)
  if (input.hasTrending) {
    act3Rails.push({ id: "rail:trending", kind: "dish_rail", railId: "trending" });
  }

  // Cycle 2: Secondary clock rail + Food directories (if not used in Slot 10)
  if (slot8IsLateNight && input.hasTopRated) {
    act3Rails.push({ id: "rail:topRated", kind: "dish_rail", railId: "topRated" });
  } else if (!slot8IsLateNight && input.hasLateNight) {
    act3Rails.push({ id: "rail:lateNight", kind: "dish_rail", railId: "lateNight" });
  }
  if (!slot10UsedDirectories && input.hasDirectories) {
    act3Rails.push({ id: "rail:directories", kind: "directories_rail" });
  }

  // Cycle 3 & 5: Dynamic Taste Stall Rails (homeSections.ts)
  const [firstCat, ...restCats] = input.categorySectionIds;
  if (firstCat) {
    act3Rails.push({ id: `cat:${firstCat}`, kind: "category_stall_rail", sectionId: firstCat });
  }

  // Cycle 4: Worth the Trip + optional Network Picks
  if (input.hasWorthTheTrip) {
    act3Rails.push({ id: "rail:worth_the_trip", kind: "worth_the_trip_rail" });
  }
  if (input.hasNetworkPicks) {
    act3Rails.push({ id: "rail:network_picks", kind: "network_picks" });
  }

  for (const catId of restCats) {
    act3Rails.push({ id: `cat:${catId}`, kind: "category_stall_rail", sectionId: catId });
  }

  // Cycle 6+: Rotating curated endless Singapore dish collections
  for (const cuisineId of input.activeCuisineRailIds) {
    act3Rails.push({
      id: `rail:cuisine:${cuisineId}`,
      kind: "dish_rail",
      railId: `cuisine:${cuisineId}`,
    });
  }

  let railCursor = 0;
  while (railCursor < act3Rails.length || featCursor < uniqueFeatured.length) {
    if (railCursor < act3Rails.length) {
      blocks.push(act3Rails[railCursor]);
      railCursor += 1;
    }
    pushFeatured(3);
  }

  return blocks;
}

export interface BuildInterleavedMallFeedInput {
  hasTopPicksSection: boolean;
  hasFoodStyles: boolean;
  hasForYou: boolean;
  hasDietaryNearby: boolean;
  hasWhatsHere: boolean;
  hasMallAround: boolean;
  hasTrending: boolean;
  hasEngagementCard: boolean;
  featuredEntries: readonly FeaturedFeedEntry[];
  featuredLoading: boolean;
}

export function buildInterleavedMallFeed(input: BuildInterleavedMallFeedInput): HomeFeedBlock[] {
  const blocks: HomeFeedBlock[] = [];
  const seen = new Set<string>();
  const uniqueFeatured = input.featuredEntries.filter((e) => {
    if (seen.has(e.item.id)) return false;
    seen.add(e.item.id);
    return true;
  });

  let featCursor = 0;
  let headerEmitted = false;
  const pushFeatured = (count: number) => {
    for (let i = 0; i < count; i += 1) {
      if (featCursor >= uniqueFeatured.length) break;
      const entry = uniqueFeatured[featCursor];
      featCursor += 1;
      blocks.push({
        id: `featured:${entry.item.id}`,
        kind: "featured_stall",
        entry,
        showSectionHeader: !headerEmitted,
        distanceBanner: entry.distanceBanner,
      });
      headerEmitted = true;
    }
  };

  // Inside a mall its own stalls lead the page.
  if (input.hasWhatsHere) blocks.push({ id: "mall:whats_here", kind: "mall_whats_here" });
  if (input.hasTopPicksSection) blocks.push({ id: "slot:top_picks", kind: "top_picks" });
  if (input.hasFoodStyles) blocks.push({ id: "slot:food_styles", kind: "food_styles" });
  if (input.hasForYou) blocks.push({ id: "mall:for_you", kind: "mall_for_you" });
  if (input.hasDietaryNearby) {
    blocks.push({ id: "rail:dietaryNearby", kind: "dish_rail", railId: "dietaryNearby" });
  }
  if (uniqueFeatured.length > 0) {
    pushFeatured(1);
  } else if (input.featuredLoading) {
    blocks.push({ id: "slot:featured_skeleton", kind: "featured_skeleton" });
  }
  pushFeatured(2);
  if (input.hasMallAround) blocks.push({ id: "mall:around", kind: "mall_around" });
  if (input.hasTrending)
    blocks.push({ id: "rail:trending", kind: "dish_rail", railId: "trending" });
  if (input.hasEngagementCard) blocks.push({ id: "slot:engagement", kind: "engagement_slot" });
  pushFeatured(uniqueFeatured.length - featCursor);

  return blocks;
}
