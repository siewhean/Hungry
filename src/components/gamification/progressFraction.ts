/**
 * Maps a mathematical [0, 1] progress fraction onto a Duolingo-style visual fill fraction.
 * When `minStarter > 0` (default `0.08`), 0% renders a visible rounded starter segment so no bar
 * starts flat empty, while any subsequent progress still scales linearly to 100%.
 */
export function visualProgressFraction(fraction: number, minStarter = 0.08): number {
  const clamped = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
  const starter = Number.isFinite(minStarter) ? Math.max(0, Math.min(0.5, minStarter)) : 0;
  if (starter <= 0) return clamped;
  return starter + (1 - starter) * clamped;
}
