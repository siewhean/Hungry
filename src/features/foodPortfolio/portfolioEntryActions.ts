// What the owner can do with one Food Portfolio diary entry, as the words of a choice sheet: rank
// the food it is, or switch it between Public and Only me. No React.

import type { ChoiceOption } from "@/store/useChoiceSheetStore";
import type { Bite, PortfolioDiaryEntry } from "@/lib/services/types";

export type PortfolioEntryAction = "rank" | "private" | "public";

/** "chicken rice" for a dish type in a sentence. */
export function dishTypeWords(foodType: string): string {
  return foodType.trim().toLowerCase();
}

/** "Chicken rice at Tian Tian" for a dish in a question. */
export function entryName(post: Pick<Bite, "dishName" | "venueName">): string {
  const dish = post.dishName?.trim() || "A dish";
  const stall = post.venueName?.trim();
  return stall ? `${dish} at ${stall}` : dish;
}

/** The sheet for one entry: its title and the choices. */
export function entryActionSheet(entry: PortfolioDiaryEntry): {
  title: string;
  message?: string;
  options: ChoiceOption[];
} {
  const title = entryName(entry.post);
  if (entry.visibility === "private") {
    return {
      title,
      message: "Only you can see this diary entry. It earns no points and can't be ranked.",
      options: [{ id: "public", label: "Make it public" }],
    };
  }
  const foodType = entry.dishFoodType?.trim();
  const options: ChoiceOption[] = [{ id: "private", label: "Make it Only me" }];
  if (foodType) options.unshift({ id: "rank", label: `Rank my ${dishTypeWords(foodType)}` });
  return { title, options };
}

/** What is known about the review that was posted together with an entry. */
export type LinkedReviewState = "linked" | "none" | "unknown";

/** Asked before an entry with a public review goes Only me: the review does not go with it. */
export function onlyMeQuestion(entry: PortfolioDiaryEntry): {
  title: string;
  message: string;
  options: ChoiceOption[];
} {
  return {
    title: `Make ${entryName(entry.post)} Only me?`,
    message:
      "This hides it from your Food Portfolio. Your review stays public on the dish page until you delete it there.",
    options: [{ id: "private", label: "Make it Only me" }],
  };
}

/** The toast after an entry went Only me: true about the review that may still be public. */
export function onlyMeToast(review: LinkedReviewState): string {
  if (review === "linked") return "Diary entry is Only me. Your review is still public.";
  if (review === "unknown") {
    return "Diary entry is Only me. If you reviewed this dish, that review is still public.";
  }
  return "Only you can see this dish now.";
}
