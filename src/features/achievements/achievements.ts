/**
 * Achievements: tiered goals computed from what a diner has done. Each achievement has a few
 * tiers (for example 10, 25, 50 and 100 dishes); the card shows progress to the next tier.
 * Pure: the screen gathers the counts, this module turns them into display rows.
 */

export type AchievementId =
  | "dish-collector"
  | "centre-hopper"
  | "stall-explorer"
  | "spice-chaser"
  | "sweet-tooth"
  | "budget-eater"
  | "critic"
  | "curator"
  | "taste-explorer"
  | "food-explorer";

export type AchievementIcon =
  | "utensils"
  | "map-pin"
  | "store"
  | "flame"
  | "candy"
  | "coins"
  | "pen"
  | "bookmark"
  | "compass"
  | "bowls";

export type AchievementInput = {
  /** Dishes marked tried or reviewed. */
  triedDishes: number;
  /** Different food centres, malls or markets the diner has visited a stall in. */
  distinctCentres: number;
  /** Stalls marked visited. */
  stallsVisited: number;
  /** Tried dishes that are noticeably spicy. */
  spicyDishes: number;
  /** Tried dishes that are noticeably sweet. */
  sweetDishes: number;
  /** Tried dishes under S$5. */
  budgetDishes: number;
  reviewsWritten: number;
  dishesSaved: number;
  /** Of the six tastes (sweet, spicy, sour, salty, rich, aromatic), how many led a tried dish. */
  tasteLeads: number;
  /** Different kinds of food tried (noodles, rice, dessert, ...). */
  foodTypes: number;
};

type AchievementDefinition = {
  id: AchievementId;
  title: string;
  /** Sentence with the unit, for example "Try {n} dishes". */
  describe: (target: number) => string;
  unit: string;
  icon: AchievementIcon;
  tiers: readonly number[];
  read: (input: AchievementInput) => number;
};

export const ACHIEVEMENT_DEFINITIONS: readonly AchievementDefinition[] = [
  {
    id: "dish-collector",
    title: "Dish collector",
    describe: (n) => `Try ${n} different ${n === 1 ? "dish" : "dishes"}`,
    unit: "dishes",
    icon: "utensils",
    tiers: [1, 10, 25, 50, 100],
    read: (input) => input.triedDishes,
  },
  {
    id: "centre-hopper",
    title: "Centre hopper",
    describe: (n) =>
      `Eat at ${n} different ${n === 1 ? "hawker centre or food court" : "hawker centres or food courts"}`,
    unit: "centres",
    icon: "map-pin",
    tiers: [1, 5, 10, 20],
    read: (input) => input.distinctCentres,
  },
  {
    id: "stall-explorer",
    title: "Stall explorer",
    describe: (n) => `Visit ${n} different ${n === 1 ? "stall" : "stalls"}`,
    unit: "stalls",
    icon: "store",
    tiers: [1, 5, 15, 30, 60],
    read: (input) => input.stallsVisited,
  },
  {
    id: "spice-chaser",
    title: "Spice chaser",
    describe: (n) => `Try ${n} spicy ${n === 1 ? "dish" : "dishes"}`,
    unit: "spicy dishes",
    icon: "flame",
    tiers: [1, 5, 15, 25],
    read: (input) => input.spicyDishes,
  },
  {
    id: "sweet-tooth",
    title: "Sweet tooth",
    describe: (n) => `Try ${n} sweet ${n === 1 ? "treat" : "treats"}`,
    unit: "sweet dishes",
    icon: "candy",
    tiers: [1, 5, 15, 25],
    read: (input) => input.sweetDishes,
  },
  {
    id: "budget-eater",
    title: "Budget eater",
    describe: (n) => `Try ${n} ${n === 1 ? "dish" : "dishes"} under S$5`,
    unit: "dishes under S$5",
    icon: "coins",
    tiers: [1, 5, 15, 40],
    read: (input) => input.budgetDishes,
  },
  {
    id: "critic",
    title: "Critic",
    describe: (n) => `Write ${n} ${n === 1 ? "review" : "reviews"}`,
    unit: "reviews",
    icon: "pen",
    tiers: [1, 5, 20, 50],
    read: (input) => input.reviewsWritten,
  },
  {
    id: "curator",
    title: "Curator",
    describe: (n) => `Save ${n} ${n === 1 ? "dish" : "dishes"} to try`,
    unit: "saved",
    icon: "bookmark",
    tiers: [1, 5, 20, 50],
    read: (input) => input.dishesSaved,
  },
  // Range, not volume: these reward trying something different rather than more of the same.
  {
    id: "taste-explorer",
    title: "Taste explorer",
    describe: (n) => `Try dishes led by ${n} of the six tastes`,
    unit: "tastes",
    icon: "compass",
    tiers: [1, 3, 5, 6],
    read: (input) => input.tasteLeads,
  },
  {
    id: "food-explorer",
    title: "Food explorer",
    describe: (n) => `Try ${n} different ${n === 1 ? "kind" : "kinds"} of food`,
    unit: "kinds of food",
    icon: "bowls",
    tiers: [1, 5, 12, 25],
    read: (input) => input.foodTypes,
  },
];

export type AchievementRow = {
  id: AchievementId;
  title: string;
  icon: AchievementIcon;
  /** Tiers reached so far (0 means not started). */
  level: number;
  totalLevels: number;
  progress: number;
  /** The next target, or the last one when everything is done. */
  target: number;
  completed: boolean;
  /** 0-1 progress towards the next target. */
  fraction: number;
  description: string;
  unit: string;
};

export type AchievementFilter = "all" | "in_progress" | "completed";
export type AchievementMedalMetal = "none" | "bronze" | "silver" | "gold";

export function achievementMedalMetal(level: number, totalLevels: number): AchievementMedalMetal {
  if (level <= 0) return "none";
  if (level >= totalLevels) return "gold";
  if (level === 1) return "bronze";
  if (level === 2) return "silver";
  return "gold";
}

export function computeAchievements(input: AchievementInput): AchievementRow[] {
  return ACHIEVEMENT_DEFINITIONS.map((definition) => {
    const progress = Math.max(0, Math.floor(definition.read(input)));
    const level = definition.tiers.filter((tier) => progress >= tier).length;
    const completed = level === definition.tiers.length;
    const target = definition.tiers[Math.min(level, definition.tiers.length - 1)] ?? 0;
    const previous = level > 0 ? (definition.tiers[level - 1] ?? 0) : 0;
    const fraction = completed
      ? 1
      : Math.max(0, Math.min(1, (progress - previous) / Math.max(1, target - previous)));
    return {
      id: definition.id,
      title: definition.title,
      icon: definition.icon,
      level,
      totalLevels: definition.tiers.length,
      progress,
      target,
      completed,
      fraction,
      description: definition.describe(target),
      unit: definition.unit,
    };
  });
}

/**
 * Sorts achievements to maximize motivation via Goal-Gradient & Zeigarnik effects:
 * 1) Active / in-progress achievements closest to the next tier first
 * 2) Unstarted achievements in definition order
 * 3) Fully mastered achievements at the bottom
 */
export function sortAchievementsForRetention(rows: readonly AchievementRow[]): AchievementRow[] {
  const indexById = new Map<AchievementId, number>(
    ACHIEVEMENT_DEFINITIONS.map((item, index) => [item.id, index]),
  );
  return [...rows].sort((a, b) => {
    const groupA = a.completed ? 2 : a.progress > 0 ? 0 : 1;
    const groupB = b.completed ? 2 : b.progress > 0 ? 0 : 1;
    if (groupA !== groupB) return groupA - groupB;

    if (groupA === 0) {
      if (Math.abs(b.fraction - a.fraction) > 1e-6) return b.fraction - a.fraction;
      const remA = Math.max(0, a.target - a.progress);
      const remB = Math.max(0, b.target - b.progress);
      if (remA !== remB) return remA - remB;
      if (b.level !== a.level) return b.level - a.level;
    }

    return (indexById.get(a.id) ?? 0) - (indexById.get(b.id) ?? 0);
  });
}

/** True when an achievement has momentum and is within 2 steps or >= 70% of its next medal. */
export function isNearAchievementUnlock(row: AchievementRow): boolean {
  if (row.completed || row.progress <= 0) return false;
  const remaining = Math.max(0, row.target - row.progress);
  return remaining <= 2 || row.fraction >= 0.7;
}

export function countAchievementMedals(rows: readonly AchievementRow[]): {
  bronze: number;
  silver: number;
  gold: number;
  totalUnlocked: number;
} {
  let bronze = 0;
  let silver = 0;
  let gold = 0;
  for (const row of rows) {
    const metal = achievementMedalMetal(row.level, row.totalLevels);
    if (metal === "bronze") bronze += 1;
    else if (metal === "silver") silver += 1;
    else if (metal === "gold") gold += 1;
  }
  return { bronze, silver, gold, totalUnlocked: bronze + silver + gold };
}

export const ACHIEVEMENT_REWARD_FLAIR: Record<
  AchievementId,
  { label: string; unlockLevel: number }
> = {
  "dish-collector": { label: "Hawker Pin", unlockLevel: 1 },
  "centre-hopper": { label: "Trail Compass", unlockLevel: 1 },
  "stall-explorer": { label: "Lantern Tag", unlockLevel: 1 },
  "spice-chaser": { label: "Chili Crown", unlockLevel: 1 },
  "sweet-tooth": { label: "Kueh Star", unlockLevel: 1 },
  "budget-eater": { label: "Kopi Charm", unlockLevel: 1 },
  critic: { label: "Golden Spoon", unlockLevel: 1 },
  curator: { label: "Bookmark Ribbon", unlockLevel: 1 },
  "taste-explorer": { label: "Palate Prism", unlockLevel: 1 },
  "food-explorer": { label: "Wok Crest", unlockLevel: 1 },
};

export type AchievementActionDescriptor =
  | {
      label: string;
      route: "Post";
    }
  | {
      label: string;
      route: "SearchResults";
      params: {
        browseMode?: "dishes" | "stalls";
        initialQuery?: string;
        initialFilter?: string;
        initialSort?: "relevance" | "nearby" | "quality" | "price";
      };
    };

export const ACHIEVEMENT_ACTION_CTA: Record<AchievementId, AchievementActionDescriptor> = {
  "dish-collector": {
    label: "Explore dishes nearby",
    route: "SearchResults",
    params: { browseMode: "dishes", initialSort: "nearby" },
  },
  "centre-hopper": {
    label: "Find hawker stalls nearby",
    route: "SearchResults",
    params: { browseMode: "stalls", initialSort: "nearby" },
  },
  "stall-explorer": {
    label: "Browse stalls nearby",
    route: "SearchResults",
    params: { browseMode: "stalls", initialSort: "nearby" },
  },
  "spice-chaser": {
    label: "Find spicy dishes nearby",
    route: "SearchResults",
    params: { browseMode: "dishes", initialFilter: "Spicy", initialSort: "nearby" },
  },
  "sweet-tooth": {
    label: "Find sweet treats nearby",
    route: "SearchResults",
    params: { browseMode: "dishes", initialQuery: "dessert", initialSort: "nearby" },
  },
  "budget-eater": {
    label: "Find dishes under S$6",
    route: "SearchResults",
    params: { browseMode: "dishes", initialFilter: "Under S$6", initialSort: "price" },
  },
  critic: {
    label: "Write a dish review",
    route: "Post",
  },
  curator: {
    label: "Discover dishes to save",
    route: "SearchResults",
    params: { browseMode: "dishes", initialSort: "quality" },
  },
  "taste-explorer": {
    label: "Explore new flavours",
    route: "SearchResults",
    params: { browseMode: "dishes", initialSort: "relevance" },
  },
  "food-explorer": {
    label: "Try another food type",
    route: "SearchResults",
    params: { browseMode: "dishes", initialSort: "relevance" },
  },
};

/** Axis value at which a dish counts as spicy or sweet for the matching achievement. */
export const ACHIEVEMENT_TASTE_THRESHOLD = 7;
/** Dishes at or under this price (S$) count for Budget eater. */
export const ACHIEVEMENT_BUDGET_PRICE = 5;
