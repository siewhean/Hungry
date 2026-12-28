/** Rankings cannot be saved yet: the server does not have them. Screens show `message` as it is. */
export class FoodRankingUnavailableError extends Error {
  readonly code = "food_ranking_unavailable";
  constructor() {
    super("Rankings are being updated. Try again later.");
    this.name = "FoodRankingUnavailableError";
  }
}

/** What to tell someone when a ranking is not saved: the server's own reason where it gave one. */
export function foodRankingErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof FoodRankingUnavailableError) return error.message;
  // 22023 is what the ranking functions raise with a sentence written for the person.
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === "22023" && typeof message === "string" && message ? message : fallback;
}
