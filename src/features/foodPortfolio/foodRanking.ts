// The food ranking page's own rules, with no React: what a diner has ranked, which dish types are
// still waiting for a best, and which dishes can take a top three place.

import type { ChoiceOption } from "@/store/useChoiceSheetStore";
import type { PortfolioDiaryEntry, PortfolioPicks } from "@/lib/services/types";

import { dishTypeWords, entryName } from "./portfolioEntryActions";

/** The most dishes one choice sheet lists; older ones are picked from the diary on Profile. */
export const RANKING_CHOICE_LIMIT = 12;

/** A dish type the diner has posted but not ranked yet, with their dishes of it, newest first. */
export interface UnrankedFood {
  foodType: string;
  entries: PortfolioDiaryEntry[];
}

/** "Mei's food ranking", or "My food ranking" on your own. */
export function rankingTitle(name: string | undefined, isSelf: boolean): string {
  if (isSelf) return "My food ranking";
  const owner = name?.trim();
  return owner ? `${owner}'s food ranking` : "Food ranking";
}

/** "Best chicken rice" */
export function bestLabel(foodType: string): string {
  return `Best ${dishTypeWords(foodType)}`;
}

/** "3 top dishes, best of 5 foods"; null when nothing is ranked. */
export function rankingSummary(picks: PortfolioPicks): string | null {
  const top = picks.topThree.length;
  const bests = picks.bests.length;
  const parts = [
    top > 0 ? `${top} top ${top === 1 ? "dish" : "dishes"}` : null,
    bests > 0 ? `best of ${bests} ${bests === 1 ? "food" : "foods"}` : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const line = parts.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** Dish types with a public dish but no best yet: most posted first, then by name. */
export function unrankedFoods(
  entries: PortfolioDiaryEntry[],
  picks: PortfolioPicks,
): UnrankedFood[] {
  const ranked = new Set(picks.bests.map((best) => best.foodType.trim().toLowerCase()));
  const byType = new Map<string, UnrankedFood>();
  for (const entry of entries) {
    const foodType = entry.dishFoodType?.trim();
    if (!foodType || entry.visibility === "private") continue;
    const key = foodType.toLowerCase();
    if (ranked.has(key)) continue;
    const group = byType.get(key);
    if (group) group.entries.push(entry);
    else byType.set(key, { foodType, entries: [entry] });
  }
  return [...byType.values()].sort(
    (a, b) => b.entries.length - a.entries.length || a.foodType.localeCompare(b.foodType),
  );
}

/** Public dishes that can take this top three place: every one but the dish already there. */
export function placeCandidates(
  entries: PortfolioDiaryEntry[],
  picks: PortfolioPicks,
  place: number,
): PortfolioDiaryEntry[] {
  const holder = picks.topThree.find((pick) => pick.place === place)?.post.id;
  return entries
    .filter((entry) => entry.visibility !== "private" && entry.post.id !== holder)
    .slice(0, RANKING_CHOICE_LIMIT);
}

/** Choice sheet rows for these dishes. One already in the top three says where it is. */
export function dishChoices(
  entries: PortfolioDiaryEntry[],
  picks?: PortfolioPicks,
): ChoiceOption[] {
  return entries.slice(0, RANKING_CHOICE_LIMIT).map((entry) => {
    const place = picks?.topThree.find((pick) => pick.post.id === entry.post.id)?.place;
    const name = entryName(entry.post);
    return { id: entry.post.id, label: place ? `${name} (now #${place})` : name };
  });
}
