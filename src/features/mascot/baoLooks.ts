export const BAO_LOOKS = ["classic", "burger", "sushi", "dumpling", "taco"] as const;
export type BaoLookSlug = (typeof BAO_LOOKS)[number];

export function isValidBaoLook(value: unknown): value is BaoLookSlug {
  return typeof value === "string" && (BAO_LOOKS as readonly string[]).includes(value);
}
