// Paired-device diagnostics only. No identifiers, coordinates, dish or profile data.
let tap: number | undefined;
export function markPhonePickTap() {
  if (process.env.EXPO_PUBLIC_ORACLE_PHONE === "1") tap = performance.now();
}

type Outcome = "layout" | "empty" | "error" | "location";
export function startPhonePickTiming() {
  if (process.env.EXPO_PUBLIC_ORACLE_PHONE !== "1") return undefined;
  const mounted = performance.now();
  const pressed = tap !== undefined && mounted - tap < 5000 ? tap : undefined;
  let recorded = false;
  return (outcome: Outcome) => {
    if (recorded) return;
    recorded = true;
    if (tap === pressed) tap = undefined;
    const sample = {
      origin: pressed === undefined ? "mount" : "tap",
      outcome,
      ms: Math.round(performance.now() - (pressed ?? mounted)),
    };
    setTimeout(() => {
      try {
        const { File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
        const file = new File(Paths.cache, "hungry-pick-layout-v1.json");
        const previous = file.exists ? JSON.parse(file.textSync()) : [];
        file.write(JSON.stringify([...previous.slice(-59), sample]));
      } catch {
        // An unavailable cache must never block a recommendation.
      }
    }, 0);
  };
}
