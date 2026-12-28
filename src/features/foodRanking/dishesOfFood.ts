import { getHungryService } from "@/lib/services/serviceProvider";
import type { PortfolioDiaryEntry } from "@/lib/services/types";
import { sameFood } from "./foodRanking";

const DIARY_PAGE = 60;

/** Your own public dishes of one food, newest first. */
export async function loadDishesOfFood(
  userId: string,
  foodType: string,
): Promise<PortfolioDiaryEntry[]> {
  const found = new Map<string, PortfolioDiaryEntry>();
  let last: PortfolioDiaryEntry | undefined;
  for (;;) {
    // n-plus-one-ok: one call for each page of 60 dishes; each page starts after the last one.
    const rows: PortfolioDiaryEntry[] = await getHungryService().foodPortfolio.getDiary(userId, {
      limit: DIARY_PAGE,
      before: last ? { publishedAt: last.post.createdAt, id: last.post.id } : undefined,
    });
    for (const entry of rows) {
      if (entry.visibility === "public" && sameFood(entry.dishFoodType, foodType)) {
        found.set(entry.post.id, entry);
      }
    }
    const next = rows.at(-1);
    // A short page is the last one; the same last dish twice would never end.
    if (rows.length < DIARY_PAGE || next?.post.id === last?.post.id) break;
    last = next;
  }
  return [...found.values()];
}
