const DELIVERY_PRICE_NOTE_PATTERN = /\s*\(was delivery[^)]*\)/gi;

/**
 * Removes legacy "(was delivery S$X.XX)" notes stored inside catalog dish descriptions
 * so diners only see the dish's actual description.
 */
export function stripDeliveryPriceNote(description: string | null | undefined): string | undefined {
  if (typeof description !== "string") return undefined;
  const cleaned = description
    .replace(DELIVERY_PRICE_NOTE_PATTERN, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}
