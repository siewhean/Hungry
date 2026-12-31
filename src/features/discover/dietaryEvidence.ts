import type { DietaryFlag, DishSummary } from "@/types/domain";

// Veto explicit conflicts only. A matching label is still required, and the
// absence of a keyword is not evidence about ingredients or certification.
const BEEF =
  /\b(?:beef|steak|brisket|wagyu|sirloin|ribeye|rendang|oxtail|short\s*ribs?)\b|牛肉|牛排/i;
const PORK =
  /\b(?:pork|bacon|lard|char\s*siu|char\s*siew|siew\s*yok|bak\s*kut\s*teh|bak\s*chor|lor\s*bak|lap\s*cheong|tonkotsu|chashu|kurobuta|iberico|spam|ham)\b|猪肉|豬肉|猪油|豬油|叉烧|叉燒/i;
const MEAT =
  /\b(?:chickens?|mutton|lamb|duck|turkey|goose|venison|sausages?|ayam)\b|鸡肉|雞肉|羊肉/i;
const FISH =
  /\b(?:fish|fishballs?|salmon|tuna|cod|saba|mackarel|mackerel|anchov(?:y|ies)|ikan\s*bilis)\b|鱼肉|魚肉|鱼丸|魚丸/i;
const MOLLUSC =
  /\b(?:clams?|mussels?|oysters?|scallops?|cockles?|hum|sotong|squid|octopus|lala)\b/i;
const SHELLFISH = /\b(?:prawns?|shrimps?|crabs?|lobsters?|crayfish|belacan)\b|虾|蝦|蟹/i;
const EGG = /\b(?:eggs?|mayo|mayonnaise|custard)\b|鸡蛋|雞蛋/i;
const DAIRY =
  /\b(?:cheese|mozzarella|cheddar|parmesan|milk|butter|cream|yogh?urt|whey|ghee)\b|牛奶|奶酪/i;
const PEANUT = /\b(?:peanuts?|satay\s+sauce|kacang)\b|花生/i;
const NUT =
  /\b(?:nuts?|almonds?|cashews?|walnuts?|pistachios?|hazelnuts?|pecans?|macadamias?|praline|nutella)\b/i;

const CONFLICTS: Partial<Record<DietaryFlag, RegExp[]>> = {
  beef_free: [BEEF],
  pork_free: [PORK],
  halal: [PORK],
  vegetarian: [MEAT, BEEF, PORK, FISH, MOLLUSC, SHELLFISH],
  vegan: [MEAT, BEEF, PORK, FISH, MOLLUSC, SHELLFISH, EGG, DAIRY, /\bhoney\b/i],
  pescatarian: [MEAT, BEEF, PORK],
  fish_free: [FISH],
  mollusc_free: [MOLLUSC],
  shellfish_free: [MOLLUSC, SHELLFISH],
  egg_free: [EGG],
  dairy_free: [DAIRY],
  peanut_free: [PEANUT],
  nut_free: [NUT, PEANUT],
  soy_free: [/\b(?:soya?|tofu|tempeh|edamame)\b|豆腐|豆浆/i],
  sesame_free: [/\b(?:sesame|tahini)\b|芝麻/i],
  mustard_free: [/\bmustard\b/i],
  celery_free: [/\bcelery\b/i],
  allium_free: [/\b(?:garlic|onions?|shallots?|leeks?|chives?|scallions?)\b/i],
  lupin_free: [/\blupins?\b/i],
  sulphite_free: [/\bsulphites?\b|\bsulfites?\b/i],
  gluten_free: [/\b(?:gluten|wheat|barley|rye)\b/i],
};

// Only remove the qualified ingredient, never waive a whole dish on the
// strength of a single word like 'halal', 'vegan' or 'egg-free'.
function ingredientText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(
      /\b(?:peanut|nut|egg|dairy|milk|gluten|wheat|soy|pork|beef|fish|shellfish|sesame|mustard|celery|lupin|allium|sulphite|sulfite|mollusc)[- ]free\b/gi,
      " ",
    )
    .replace(
      /\b(?:plant[- ]?based|vegan|vegetarian|mock|impossible|beyond|meatless)\s+(?:beef(?:\s+rendang)?|chicken|pork|fish|bacon|ham|sausage|prawn|duck|lamb)\b/gi,
      " ",
    )
    .replace(/\b(chicken|mutton|lamb|duck)\s+rendang\b/gi, "$1")
    .replace(
      /\b((?:lion(?:'s)?\s+mane\s+)?(?:mushroom|tofu|tempeh|jackfruit|soy|soya|vegetable|veg))\s+rendang\b/gi,
      "$1",
    )
    .replace(/\b(pork|chicken|fish|salmon|tofu|tuna|ham)\s+steak\b/gi, "$1")
    .replace(/\b(turkey|beef|chicken)\s+(?:bacon|ham)\b/gi, "$1")
    .replace(/\bchicken\s+(?:char\s*siew|bak\s*kut\s*teh)\b/gi, "chicken")
    .replace(/\b(oat|soy|soya|almond|coconut|rice|cashew)\s+milk\b/gi, "$1")
    .replace(/\b(peanut|almond|cashew)\s+butter\b/gi, "$1")
    .replace(/\bcoconut\s+cream\b/gi, "coconut");
}

export function detectDietaryContradictions(
  dish: Pick<DishSummary, "name" | "dietaryFlags"> & { description?: string },
  requiredFlags: readonly DietaryFlag[],
): DietaryFlag[] {
  if (!requiredFlags.length) return [];
  // Do not let a qualifier in the title change the meaning of the description.
  const text = ingredientText(dish.name ?? "") + " " + ingredientText(dish.description ?? "");
  return requiredFlags.filter((flag) => CONFLICTS[flag]?.some((pattern) => pattern.test(text)));
}

export function hasVerifiedDietaryEvidence(
  dish: Pick<DishSummary, "name" | "dietaryFlags"> & { description?: string },
  requiredFlags: readonly DietaryFlag[],
): boolean {
  if (!requiredFlags.length) return true;
  if (!requiredFlags.every((flag) => dish.dietaryFlags?.includes(flag))) return false;
  return detectDietaryContradictions(dish, requiredFlags).length === 0;
}
