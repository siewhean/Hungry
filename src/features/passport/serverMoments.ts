import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";

export function hasServerPassportMoments(): boolean {
  return Boolean(getHungryService().passport.claimMoments);
}

/** A null result means the server could not decide, so leave the moment available to retry. */
export async function claimPassportMoments(
  userId: string,
  ids: string[],
): Promise<Set<string> | null> {
  const claim = getHungryService().passport.claimMoments;
  if (!claim) return new Set(ids);
  try {
    return new Set(await claim(userId, ids));
  } catch (error) {
    reportError(error, { screen: "Passport", action: "claim_moments" });
    return null;
  }
}
