const DELIVERY_PRICE_NOTE_PATTERN = /\s*\(was delivery[^)]*\)/gi;
const HTML_TAG_PATTERN = /<[^>]*>/g;
const NAMED_HTML_ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
};
const NAMED_HTML_ENTITY_PATTERN = /&(?:nbsp|amp|quot|#39|apos|lt|gt);/gi;
const DECIMAL_HTML_ENTITY_PATTERN = /&#(\d+);/g;
const DECODED_HTML_TAG_PATTERN = /<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/gi;
const HEX_HTML_ENTITY_PATTERN = /&#x([0-9a-f]+);/gi;
const BARE_NUMBER_PATTERN = /^\d+(?:[.,]\d+)?$/;
const BARE_PRICE_OR_RANGE_PATTERN =
  /^(?:(?:S?\$|SGD)\s*)?\d+(?:[.,]\d{1,2})?(?:\s*(?:[-–—~]|to)\s*(?:(?:S?\$|SGD)\s*)?\d+(?:[.,]\d{1,2})?)?$/i;

function decodeHtmlEntities(value: string): string {
  return value
    .replace(
      NAMED_HTML_ENTITY_PATTERN,
      (match) => NAMED_HTML_ENTITIES[match.toLowerCase()] ?? match,
    )
    .replace(DECIMAL_HTML_ENTITY_PATTERN, (match, digits: string) => {
      const code = Number.parseInt(digits, 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(HEX_HTML_ENTITY_PATTERN, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    });
}

/**
 * Normalizes catalog dish descriptions for display: strips HTML tags/entities,
 * removes legacy "(was delivery ...)" notes, collapses whitespace, and suppresses
 * bare numeric or price-only values imported from supplier feeds.
 */
export function cleanDishDescription(description: string | null | undefined): string | undefined {
  if (typeof description !== "string") return undefined;
  const cleaned = decodeHtmlEntities(description.replace(HTML_TAG_PATTERN, " "))
    // Some feeds escape the markup itself ("&lt;p&gt;"), so tags can appear after decoding.
    .replace(DECODED_HTML_TAG_PATTERN, " ")
    .replace(DELIVERY_PRICE_NOTE_PATTERN, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;
  if (BARE_NUMBER_PATTERN.test(cleaned) || BARE_PRICE_OR_RANGE_PATTERN.test(cleaned)) {
    return undefined;
  }
  return cleaned;
}

/**
 * Removes legacy "(was delivery S$X.XX)" notes stored inside catalog dish descriptions
 * (along with HTML markup and bare numeric prices) so diners only see actual descriptions.
 */
export function stripDeliveryPriceNote(description: string | null | undefined): string | undefined {
  return cleanDishDescription(description);
}
