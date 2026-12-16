/**
 * Food groups and the dish types inside each one, matching dishes.food_category and
 * dishes.food_type as labelled on 2026-12-15. A group is sent to the catalog as a food keyword,
 * and the catalog matches it against each dish's group, so picking "Rice" also finds Chicken Rice.
 * Types are listed by how many dishes carry them; types with under 20 dishes are left out.
 *
 * This is a hand-kept copy of the catalogue's labels as they stood on 15 December 2026, not read
 * from the server. When dishes.food_category or dishes.food_type labels change, update it by hand.
 * A food type missing from this list still works: the Filters sheet offers the release's common
 * types under "Popular" whether or not they are listed here, and a picked type is sent to the
 * catalog as a keyword either way (it simply has no group).
 */
export const FOOD_TYPE_GROUPS: readonly { group: string; types: readonly string[] }[] = [
  {
    group: "Drinks",
    types: [
      "Coffee",
      "Tea",
      "Kopi & Teh",
      "Bubble Tea",
      "Juices & Smoothies",
      "Milk & Chocolate Drinks",
      "Soft Drinks & Water",
      "Alcoholic Drinks",
    ],
  },
  {
    group: "Bakery & Desserts",
    types: [
      "Cakes & Tarts",
      "Bread & Pastries",
      "Local Desserts",
      "Waffles & Pancakes",
      "Cookies & Biscuits",
      "Ice Cream",
      "Desserts (Other)",
      "Donuts & Churros",
    ],
  },
  {
    group: "Western",
    types: [
      "Sandwiches & Wraps",
      "Burgers",
      "Fried Chicken",
      "Pasta",
      "Breakfast & Brunch",
      "Fries & Sides",
      "Salads & Bowls",
      "Steak & Grill",
      "Pizza",
      "Hot Dogs & Sausages",
      "Mexican",
      "Western Mains",
      "Western Soups",
      "Fish & Chips",
    ],
  },
  {
    group: "Local Favourites",
    types: [
      "Kaya Toast",
      "Kueh",
      "Zi Char",
      "Dumplings",
      "Dim Sum & Bao",
      "Otah",
      "Ayam Penyet & Indonesian",
      "Roti Prata",
      "Crab & Lobster",
      "Chee Cheong Fun",
      "Curry Puff",
      "Satay",
      "Thosai",
      "Popiah",
      "Fish Head Curry",
      "Carrot Cake (Chai Tow Kway)",
      "Murtabak",
      "Oyster Omelette",
      "Rojak",
    ],
  },
  {
    group: "Mains",
    types: [
      "Chicken Dishes",
      "Seafood Dishes",
      "Vegetable Dishes",
      "Pork Dishes",
      "Meat Dishes",
      "Egg Dishes",
    ],
  },
  {
    group: "Rice",
    types: [
      "Fried Rice",
      "Rice Dishes (Other)",
      "Nasi Lemak",
      "Curry Rice",
      "Donburi & Rice Bowls",
      "Chicken Rice",
      "Porridge",
      "Nasi Padang & Malay",
      "Bento",
      "Char Siew & Roast Meat",
      "Claypot",
      "Biryani",
      "Duck Rice",
    ],
  },
  {
    group: "Noodles",
    types: [
      "Laksa",
      "Noodles (Other)",
      "Mee Siam",
      "Bee Hoon",
      "Bak Chor Mee",
      "Mee Rebus",
      "Prawn Noodles",
      "Mee Goreng",
      "Ramen",
      "Udon & Soba",
      "Hor Fun",
      "Curry Noodles",
      "Lor Mee",
      "Beef Noodles",
      "Hokkien Mee",
      "La Mian",
      "Char Kway Teow",
      "Fishball Noodles",
      "Wanton Mee",
      "Pad Thai",
      "Ban Mian",
    ],
  },
  {
    group: "Asian",
    types: [
      "Japanese Dishes",
      "Sushi & Sashimi",
      "Thai",
      "Kebab & Middle Eastern",
      "Indian Curry & Naan",
      "Korean",
      "Chinese Dishes",
      "Vietnamese & Spring Rolls",
    ],
  },
  { group: "Sets & Bundles", types: ["Set Meals & Bundles"] },
  { group: "Snacks & Sides", types: ["Sauces & Add-ons"] },
  {
    group: "Soups & Hotpot",
    types: [
      "Soups",
      "Bak Kut Teh",
      "Yong Tau Foo",
      "Hotpot & Steamboat",
      "Fish Soup",
      "Mala",
      "Herbal & Meat Soups",
      "Tom Yum",
    ],
  },
];

export const FOOD_GROUP_NAMES: readonly string[] = FOOD_TYPE_GROUPS.map((entry) => entry.group);

const GROUP_BY_TYPE = new Map<string, string>(
  FOOD_TYPE_GROUPS.flatMap((entry) =>
    entry.types.map((type) => [type.toLowerCase(), entry.group] as const),
  ),
);

export function isFoodGroup(value: string): boolean {
  return FOOD_GROUP_NAMES.some((group) => group.toLowerCase() === value.trim().toLowerCase());
}

/** The group a dish type belongs to, or null when it is not one of the listed types. */
export function foodGroupOf(type: string): string | null {
  return GROUP_BY_TYPE.get(type.trim().toLowerCase()) ?? null;
}

/** The dish types listed under a group, or an empty list for an unknown group. */
export function foodTypesInGroup(group: string): readonly string[] {
  const key = group.trim().toLowerCase();
  return FOOD_TYPE_GROUPS.find((entry) => entry.group.toLowerCase() === key)?.types ?? [];
}
