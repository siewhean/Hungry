const VERSION = /^\d{1,5}(\.\d{1,5}){0,2}$/;

export const isValidAppVersion = (value: string) => VERSION.test(value);

export function isOlderAppVersion(current: string, minimum: string): boolean {
  if (!VERSION.test(current) || !VERSION.test(minimum)) return false;
  const currentParts = current.split(".").map(Number);
  const minimumParts = minimum.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (currentParts[index] ?? 0) - (minimumParts[index] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}
