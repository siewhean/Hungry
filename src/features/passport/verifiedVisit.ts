import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";

const MAX_FIX_AGE_MS = 2 * 60_000;
const MAX_ACCURACY_METRES = 75;
const FIX_TIMEOUT_MS = 3_000;

interface VisitFix {
  coords: { latitude: number; longitude: number; accuracy: number | null };
  timestamp: number;
  mocked?: boolean;
}

export function isUsableVisitFix(
  fix: VisitFix | null,
  now: number,
): fix is VisitFix & { coords: { accuracy: number } } {
  if (!fix || fix.mocked || fix.coords.accuracy === null) return false;
  const { latitude, longitude, accuracy } = fix.coords;
  const age = now - fix.timestamp;
  return (
    age >= -5_000 &&
    age <= MAX_FIX_AGE_MS &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    accuracy >= 0 &&
    accuracy <= MAX_ACCURACY_METRES
  );
}

/** Tried is usable even when the phone cannot supply a qualifying physical check-in. */
export async function recordVerifiedVisit(venueId: string, userId: string): Promise<number> {
  const record = getHungryService().passport.recordVerifiedVisit;
  if (!record || !userId || !venueId) return 0;
  try {
    const Location = require("expo-location") as typeof import("expo-location");
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== "granted") return 0;
    let fix: VisitFix | null = await Location.getLastKnownPositionAsync({
      maxAge: MAX_FIX_AGE_MS,
      requiredAccuracy: MAX_ACCURACY_METRES,
    });
    if (!isUsableVisitFix(fix, Date.now())) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        fix = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise<null>((resolve) => {
            timeout = setTimeout(() => resolve(null), FIX_TIMEOUT_MS);
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
    }
    if (!isUsableVisitFix(fix, Date.now())) return 0;
    return await record({
      venueId,
      userId,
      ...fix.coords,
      fixedAt: new Date(fix.timestamp).toISOString(),
    });
  } catch (error) {
    reportError(error, { screen: "Passport", action: "verify_visit" });
    return 0;
  }
}
