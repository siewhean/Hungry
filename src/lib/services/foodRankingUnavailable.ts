/** Rankings cannot be saved yet: the server does not have them. Screens show `message` as it is. */
export class FoodRankingUnavailableError extends Error {
  readonly code = "food_ranking_unavailable";
  constructor() {
    super("Rankings are being updated. Try again later.");
    this.name = "FoodRankingUnavailableError";
  }
}
