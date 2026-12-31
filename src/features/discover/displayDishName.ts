// Confirmed catalogue suffixes in the Pioneer menu sample. Keep arbitrary
// parentheticals (sizes, flavours, portions, allergens) and unrelated SKUs.
const PRODUCT_SUFFIX = /\s+\((?:CDC|DM4?|HK2|M3|MN2|MYMB?|SDC|TDC|TKDK)(?:_(Mini|Block))?_\d{2}\)$/;

/** Presentation only. Navigation, matching and analytics keep the original dish. */
export function displayDishName(name: string): string {
  const title = name.trim();
  const suffix = PRODUCT_SUFFIX.exec(title);
  if (!suffix) return title;
  const base = title.slice(0, suffix.index);
  const variant = suffix[1];
  // A size or format may appear only inside the identifier.
  return variant && !base.toLowerCase().endsWith(variant.toLowerCase())
    ? `${base} (${variant})`
    : base;
}
