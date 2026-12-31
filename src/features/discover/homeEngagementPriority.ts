export type HomeEngagementKind =
  | "taste_quiz"
  | "next_stamp"
  | "weekly_recap"
  | "welcome_back"
  | "meal_picks";

export interface HomeEngagementInputs {
  hasDiscoverContent: boolean;
  isSignedIn: boolean;
  hasAnyDish: boolean;
  hasTasteProfile: boolean;
  passportEnabled: boolean;
  hasWelcomeBack: boolean;
  hasMealPicksOffer: boolean;
  hasWeeklyRecap: boolean;
}

/**
 * Consolidates up to 6 previously stacked non-food promo cards into at most
 * 1 priority engagement slot on the Home screen.
 *
 * Priority order: TasteQuiz > NextStamp > WeeklyRecap > WelcomeBack > MealPicks.
 */
export function selectHomeEngagementCard(input: HomeEngagementInputs): HomeEngagementKind | null {
  if (!input.hasDiscoverContent) return null;
  if (input.isSignedIn && input.hasAnyDish && !input.hasTasteProfile) return "taste_quiz";
  if (input.isSignedIn && input.passportEnabled) return "next_stamp";
  if (input.isSignedIn && input.hasWeeklyRecap) return "weekly_recap";
  if (input.hasWelcomeBack) return "welcome_back";
  if (input.hasMealPicksOffer) return "meal_picks";
  return null;
}
