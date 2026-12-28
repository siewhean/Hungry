/**
 * Decide for Me questions: cuisine, rice or noodles, price and flavour. Every question has a
 * "Decide for me" answer that leaves that question open, so a diner can answer one question
 * or none. The answers narrow the taste-ranked candidates and never empty the list.
 */
import type { DishDetail, TasteVector } from "@/types/domain";

export type DecideQuestionId = "cuisine" | "staple" | "price" | "flavour";

export type DecideOption = {
  id: string;
  label: string;
  /** Whole words matched against the dish name, food type tag and taste tags. */
  keywords?: string[];
  /** Price ceiling in S$ for the price question. */
  maxPrice?: number;
  /** Taste axis that must be strong for the flavour question. */
  axis?: keyof TasteVector;
};

export type DecideQuestion = {
  id: DecideQuestionId;
  title: string;
  options: DecideOption[];
};

/** The id every question uses for "leave this to the app". */
export const DECIDE_FOR_ME_OPTION_ID = "decide";

const DECIDE_OPTION: DecideOption = { id: DECIDE_FOR_ME_OPTION_ID, label: "Decide for me" };

export const DECIDE_QUESTIONS: readonly DecideQuestion[] = [
  {
    id: "cuisine",
    title: "What kind of food?",
    options: [
      { id: "local", label: "Local", keywords: ["local", "singapore", "hawker"] },
      { id: "chinese", label: "Chinese", keywords: ["chinese", "cantonese", "teochew", "hokkien"] },
      { id: "malay", label: "Malay", keywords: ["malay", "nasi", "satay"] },
      { id: "indian", label: "Indian", keywords: ["indian", "prata", "biryani", "curry"] },
      {
        id: "japanese-korean",
        label: "Japanese or Korean",
        keywords: ["japanese", "korean", "ramen", "sushi"],
      },
      { id: "western", label: "Western", keywords: ["western", "burger", "pasta", "steak"] },
      DECIDE_OPTION,
    ],
  },
  {
    id: "staple",
    title: "Rice, noodles or something else?",
    options: [
      { id: "rice", label: "Rice", keywords: ["rice", "nasi", "biryani"] },
      {
        id: "noodles",
        label: "Noodles",
        keywords: ["noodle", "mee", "laksa", "ramen", "pasta", "kway teow", "bee hoon"],
      },
      { id: "soup", label: "Soup", keywords: ["soup", "bak kut teh", "broth"] },
      {
        id: "snack",
        label: "Snack or bread",
        keywords: ["prata", "bread", "satay", "snack", "toast"],
      },
      {
        id: "dessert",
        label: "Dessert or drink",
        keywords: ["dessert", "drink", "ice", "cendol", "tea", "coffee"],
      },
      DECIDE_OPTION,
    ],
  },
  {
    id: "price",
    title: "How much do you want to spend?",
    options: [
      { id: "under5", label: "Under S$5", maxPrice: 5 },
      { id: "under8", label: "Under S$8", maxPrice: 8 },
      { id: "under12", label: "Under S$12", maxPrice: 12 },
      DECIDE_OPTION,
    ],
  },
  {
    id: "flavour",
    title: "What flavour are you after?",
    options: [
      { id: "spicy", label: "Spicy", axis: "spicy" },
      { id: "sweet", label: "Sweet", axis: "sweet" },
      { id: "sour", label: "Sour or tangy", axis: "sour" },
      { id: "rich", label: "Rich and savoury", axis: "rich" },
      DECIDE_OPTION,
    ],
  },
];

/** Chosen option id per question; a missing question counts as "Decide for me". */
export type DecideAnswers = Partial<Record<DecideQuestionId, string>>;

/** Level at which a dish counts as having the flavour the diner asked for. */
const FLAVOUR_MIN_LEVEL = 6;

function findOption(
  questionId: DecideQuestionId,
  answers: DecideAnswers,
): DecideOption | undefined {
  const chosen = answers[questionId];
  if (!chosen || chosen === DECIDE_FOR_ME_OPTION_ID) return undefined;
  return DECIDE_QUESTIONS.find((question) => question.id === questionId)?.options.find(
    (option) => option.id === chosen,
  );
}

/** The quiz's words for noodles, rice and the rest, for the Hungry Wheel's food chips. */
export const DECIDE_STAPLE_KEYWORDS: Readonly<Record<string, string[] | undefined>> =
  Object.fromEntries(
    DECIDE_QUESTIONS.find((question) => question.id === "staple")?.options.map((option) => [
      option.id,
      option.keywords,
    ]) ?? [],
  );

/** The fields the server search matches keywords on (search_dishes), so both agree. */
function dishText(dish: DishDetail): string {
  return [
    dish.name,
    dish.foodTypeTag ?? "",
    dish.course ?? "",
    ...dish.tasteTags,
    ...(dish.cuisineTags ?? []),
  ]
    .join(" ")
    .toLowerCase();
}

/**
 * Whole-word match, plurals allowed: "ice" matches "ice kachang" but not "chicken rice", and
 * "noodle" matches "noodles". Keywords are plain lower-case words.
 */
function matchesKeyword(text: string, keyword: string): boolean {
  return new RegExp(`(^|[^a-z])${keyword}(s|es)?([^a-z]|$)`).test(text);
}

export function dishMatchesKeywords(dish: DishDetail, keywords: string[] | undefined): boolean {
  if (!keywords?.length) return true;
  const text = dishText(dish);
  return keywords.some((keyword) => matchesKeyword(text, keyword));
}

const QUESTION_ORDER: readonly DecideQuestionId[] = ["cuisine", "staple", "price", "flavour"];

/** True when at least one answer narrows the search. */
export function hasDecideConstraints(answers: DecideAnswers): boolean {
  return QUESTION_ORDER.some((id) => Boolean(findOption(id, answers)));
}

/** The price ceiling the diner chose, sent to the server search. */
export function decideAnswerMaxPrice(answers: DecideAnswers): number | undefined {
  return findOption("price", answers)?.maxPrice;
}

export type DecideServerAnswer = "staple" | "cuisine" | "price";

/**
 * The answers the server search can filter on, least important first: when nothing fits all of
 * them the screen drops them in this order. Flavour stays on the phone (it reads the taste bars).
 */
export const DECIDE_DROP_ORDER: readonly DecideServerAnswer[] = ["staple", "cuisine", "price"];

/** Keywords and price ceiling for the server search, leaving out the answers in `dropped`. */
export function decideServerFilters(
  answers: DecideAnswers,
  dropped: readonly DecideServerAnswer[] = [],
): { cuisineKeywords?: string[]; stapleKeywords?: string[]; maxPrice?: number } {
  const cuisine = dropped.includes("cuisine") ? undefined : findOption("cuisine", answers);
  const staple = dropped.includes("staple") ? undefined : findOption("staple", answers);
  const price = dropped.includes("price") ? undefined : findOption("price", answers);
  return {
    ...(cuisine?.keywords ? { cuisineKeywords: cuisine.keywords } : {}),
    ...(staple?.keywords ? { stapleKeywords: staple.keywords } : {}),
    ...(price?.maxPrice !== undefined ? { maxPrice: price.maxPrice } : {}),
  };
}

/** Which of the server-side answers the diner actually gave, in drop order. */
export function givenServerAnswers(answers: DecideAnswers): DecideServerAnswer[] {
  return DECIDE_DROP_ORDER.filter((id) => Boolean(findOption(id, answers)));
}

/** The answered questions in quiz order, as labels for the result screen's chips. */
export function describeDecideAnswers(
  answers: DecideAnswers,
): { questionId: DecideQuestionId; label: string }[] {
  return QUESTION_ORDER.flatMap((questionId) => {
    const option = findOption(questionId, answers);
    return option ? [{ questionId, label: option.label }] : [];
  });
}

export interface DecideAnswerResult {
  dishes: DishDetail[];
  /** Answered questions that were dropped because no dish fitted them. */
  relaxed: DecideQuestionId[];
}

/**
 * Keeps the dishes that fit every answered question. Each question is applied in turn and a
 * question that would empty the list is skipped and reported in `relaxed`, so the diner always
 * gets something to eat and is told which answer was dropped.
 */
export function applyDecideAnswers(
  dishes: DishDetail[],
  answers: DecideAnswers,
): DecideAnswerResult {
  let current = dishes;
  const relaxed: DecideQuestionId[] = [];
  const apply = (questionId: DecideQuestionId, keep: (dish: DishDetail) => boolean) => {
    if (!current.length) return;
    const next = current.filter(keep);
    if (next.length) current = next;
    else relaxed.push(questionId);
  };
  const cuisine = findOption("cuisine", answers);
  if (cuisine) apply("cuisine", (dish) => dishMatchesKeywords(dish, cuisine.keywords));
  const staple = findOption("staple", answers);
  if (staple) apply("staple", (dish) => dishMatchesKeywords(dish, staple.keywords));
  const price = findOption("price", answers);
  if (price?.maxPrice !== undefined) {
    const ceiling = price.maxPrice;
    apply("price", (dish) => dish.price > 0 && dish.price <= ceiling);
  }
  const flavour = findOption("flavour", answers);
  if (flavour?.axis) {
    const axis = flavour.axis;
    apply("flavour", (dish) => dish.tasteVector[axis] >= FLAVOUR_MIN_LEVEL);
  }
  return { dishes: current, relaxed };
}

export function filterByDecideAnswers(dishes: DishDetail[], answers: DecideAnswers): DishDetail[] {
  return applyDecideAnswers(dishes, answers).dishes;
}
