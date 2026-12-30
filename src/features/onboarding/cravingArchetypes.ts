import type { ImageSourcePropType } from "react-native";

import { ONBOARDING_FOOD_IMAGES } from "@/app/screens/onboarding/onboardingFoodImages";
import { matchesAllDietaryFlags } from "@/app/screens/onboarding/resultPicks";
import type { DietaryFlag, DishDetail, TasteVector } from "@/types/domain";

export interface CravingArchetype {
  id: string;
  name: string;
  subtitle: string;
  foodTypeTag: string;
  tasteTags: string[];
  tasteVector: TasteVector;
  dietaryFlags: readonly DietaryFlag[];
  imageSource: ImageSourcePropType;
}

const EXTRA_FOOD_IMAGES = {
  rotiPrata: require("../../assets/onboarding/food/roti-prata.webp") as ImageSourcePropType,
  bibimbap: require("../../assets/onboarding/food/bibimbap.webp") as ImageSourcePropType,
  yongTauFoo: require("../../assets/onboarding/food/yong-tau-foo.webp") as ImageSourcePropType,
};

/**
 * 19 provenanced local Singapore food styles shown on OnboardingDishGrid (0 ms load, works offline
 * and across every dietary filter). Each selection seeds the 6-axis taste vector and PreferenceV3.
 */
export const CRAVING_ARCHETYPES: readonly CravingArchetype[] = [
  {
    id: "craving-chicken-rice",
    name: "Hainanese Chicken Rice",
    subtitle: "Fragrant · Savoury",
    foodTypeTag: "Chicken rice",
    tasteTags: ["Savoury", "Fragrant"],
    tasteVector: { sweet: 2.5, spicy: 2.5, sour: 1, salty: 6, rich: 5.5, aromatic: 7.5 },
    dietaryFlags: ["pork_free", "beef_free", "dairy_free", "nut_free", "shellfish_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.chickenRice,
  },
  {
    id: "craving-laksa",
    name: "Laksa",
    subtitle: "Creamy · Spicy",
    foodTypeTag: "Laksa",
    tasteTags: ["Spicy", "Rich", "Aromatic"],
    tasteVector: { sweet: 3.5, spicy: 6.5, sour: 2.5, salty: 6.5, rich: 8, aromatic: 8.5 },
    dietaryFlags: ["pork_free", "beef_free", "dairy_free", "nut_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.laksa,
  },
  {
    id: "craving-nasi-lemak",
    name: "Nasi Lemak",
    subtitle: "Coconut · Sambal",
    foodTypeTag: "Nasi lemak",
    tasteTags: ["Fragrant", "Spicy", "Savoury"],
    tasteVector: { sweet: 4, spicy: 5.5, sour: 2, salty: 6, rich: 7, aromatic: 8 },
    dietaryFlags: ["halal", "pork_free", "beef_free", "dairy_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.nasiLemak,
  },
  {
    id: "craving-char-kway-teow",
    name: "Char Kway Teow",
    subtitle: "Wok hei · Smoky",
    foodTypeTag: "Char kway teow",
    tasteTags: ["Smoky", "Rich", "Sweet-savoury"],
    tasteVector: { sweet: 5, spicy: 4.5, sour: 1.5, salty: 7.5, rich: 8.5, aromatic: 7 },
    dietaryFlags: ["beef_free", "dairy_free", "nut_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.charKwayTeow,
  },
  {
    id: "craving-satay",
    name: "Satay",
    subtitle: "Chargrilled · Nutty",
    foodTypeTag: "Satay",
    tasteTags: ["Sweet", "Smoky", "Aromatic"],
    tasteVector: { sweet: 6, spicy: 4, sour: 2, salty: 6, rich: 7, aromatic: 8 },
    dietaryFlags: ["halal", "pork_free", "dairy_free", "shellfish_free", "gluten_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.satay,
  },
  {
    id: "craving-fish-soup",
    name: "Sliced Fish Soup",
    subtitle: "Light · Comforting",
    foodTypeTag: "Fish soup",
    tasteTags: ["Light", "Clean", "Warm"],
    tasteVector: { sweet: 2, spicy: 0.5, sour: 1.5, salty: 4.5, rich: 3, aromatic: 5 },
    dietaryFlags: [
      "pork_free",
      "beef_free",
      "pescatarian",
      "dairy_free",
      "nut_free",
      "gluten_free",
      "low_carb",
    ],
    imageSource: ONBOARDING_FOOD_IMAGES.fishSoup,
  },
  {
    id: "craving-mala",
    name: "Mala Xiang Guo",
    subtitle: "Numbing · Fiery",
    foodTypeTag: "Mala",
    tasteTags: ["Fiery", "Numbing", "Bold"],
    tasteVector: { sweet: 2, spicy: 9.5, sour: 2, salty: 8, rich: 7.5, aromatic: 9 },
    dietaryFlags: ["dairy_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.mala,
  },
  {
    id: "craving-roti-prata",
    name: "Roti Prata & Curry",
    subtitle: "Crispy · Spiced",
    foodTypeTag: "Roti prata",
    tasteTags: ["Crispy", "Spiced", "Comfort"],
    tasteVector: { sweet: 2.5, spicy: 5, sour: 2.5, salty: 5.5, rich: 6.5, aromatic: 7.5 },
    dietaryFlags: ["halal", "pork_free", "beef_free", "vegetarian", "nut_free", "shellfish_free"],
    imageSource: EXTRA_FOOD_IMAGES.rotiPrata,
  },
  {
    id: "craving-yong-tau-foo",
    name: "Yong Tau Foo",
    subtitle: "Fresh · Balanced",
    foodTypeTag: "Yong tau foo",
    tasteTags: ["Light", "Fresh", "Balanced"],
    tasteVector: { sweet: 2.5, spicy: 2, sour: 1.5, salty: 5, rich: 3.5, aromatic: 4.5 },
    dietaryFlags: [
      "pork_free",
      "beef_free",
      "vegetarian",
      "vegan",
      "dairy_free",
      "nut_free",
      "gluten_free",
      "low_carb",
    ],
    imageSource: EXTRA_FOOD_IMAGES.yongTauFoo,
  },
  {
    id: "craving-nasi-briyani",
    name: "Nasi Briyani",
    subtitle: "Aromatic · Spiced",
    foodTypeTag: "Nasi briyani",
    tasteTags: ["Aromatic", "Spiced", "Hearty"],
    tasteVector: { sweet: 3, spicy: 6, sour: 3, salty: 6.5, rich: 7.5, aromatic: 9.5 },
    dietaryFlags: ["halal", "pork_free", "beef_free", "shellfish_free", "gluten_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.nasiBriyani,
  },
  {
    id: "craving-carrot-cake",
    name: "Carrot Cake",
    subtitle: "Wok-fried · Savoury",
    foodTypeTag: "Carrot cake",
    tasteTags: ["Savoury", "Crispy", "Sweet-dark"],
    tasteVector: { sweet: 5, spicy: 2.5, sour: 1, salty: 6.5, rich: 6, aromatic: 5.5 },
    dietaryFlags: ["pork_free", "beef_free", "vegetarian", "dairy_free", "nut_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.carrotCake,
  },
  {
    id: "craving-mee-siam",
    name: "Mee Siam",
    subtitle: "Tangy · Sweet-spicy",
    foodTypeTag: "Mee siam",
    tasteTags: ["Tangy", "Spicy", "Aromatic"],
    tasteVector: { sweet: 5.5, spicy: 6, sour: 7.5, salty: 6, rich: 5.5, aromatic: 7.5 },
    dietaryFlags: ["halal", "pork_free", "beef_free", "dairy_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.meeSiam,
  },
  {
    id: "craving-kaya-toast",
    name: "Kaya Toast Set",
    subtitle: "Sweet · Kopitiam",
    foodTypeTag: "Kaya toast",
    tasteTags: ["Sweet", "Toasty", "Classic"],
    tasteVector: { sweet: 7.5, spicy: 0, sour: 0.5, salty: 3.5, rich: 5.5, aromatic: 6 },
    dietaryFlags: ["halal", "pork_free", "beef_free", "vegetarian", "nut_free", "shellfish_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.kayaToast,
  },
  {
    id: "craving-ramen",
    name: "Tonkotsu Ramen",
    subtitle: "Rich · Umami",
    foodTypeTag: "Ramen",
    tasteTags: ["Rich", "Umami", "Noodles"],
    tasteVector: { sweet: 2.5, spicy: 2, sour: 1, salty: 7.5, rich: 9, aromatic: 6.5 },
    dietaryFlags: ["beef_free", "dairy_free", "nut_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.ramenSet,
  },
  {
    id: "craving-japanese-curry",
    name: "Japanese Curry Rice",
    subtitle: "Warm · Velvety",
    foodTypeTag: "Japanese curry",
    tasteTags: ["Rich", "Mild spice", "Comfort"],
    tasteVector: { sweet: 5, spicy: 3.5, sour: 2, salty: 6, rich: 7.5, aromatic: 7 },
    dietaryFlags: ["pork_free", "beef_free", "nut_free", "shellfish_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.japaneseCurry,
  },
  {
    id: "craving-bibimbap",
    name: "Bibimbap",
    subtitle: "Balanced · Gochujang",
    foodTypeTag: "Bibimbap",
    tasteTags: ["Balanced", "Tangy", "Spicy"],
    tasteVector: { sweet: 4.5, spicy: 5.5, sour: 4, salty: 6, rich: 5.5, aromatic: 6.5 },
    dietaryFlags: ["pork_free", "dairy_free", "shellfish_free"],
    imageSource: EXTRA_FOOD_IMAGES.bibimbap,
  },
  {
    id: "craving-korean-stew",
    name: "Kimchi Jjigae",
    subtitle: "Tangy · Bubbling",
    foodTypeTag: "Korean stew",
    tasteTags: ["Tangy", "Spicy", "Hearty"],
    tasteVector: { sweet: 3, spicy: 7, sour: 7, salty: 7, rich: 6.5, aromatic: 7 },
    dietaryFlags: ["beef_free", "dairy_free", "nut_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.budaeJjigae,
  },
  {
    id: "craving-kueh-tutu",
    name: "Kueh Tutu",
    subtitle: "Steamed · Coconut",
    foodTypeTag: "Kueh tutu",
    tasteTags: ["Light sweet", "Fragrant", "Snack"],
    tasteVector: { sweet: 6.5, spicy: 0, sour: 0.5, salty: 1.5, rich: 4, aromatic: 7 },
    dietaryFlags: [
      "halal",
      "pork_free",
      "beef_free",
      "vegetarian",
      "vegan",
      "dairy_free",
      "egg_free",
      "fish_free",
      "shellfish_free",
      "gluten_free",
    ],
    imageSource: ONBOARDING_FOOD_IMAGES.kuehTutu,
  },
  {
    id: "craving-pandan-cake",
    name: "Pandan Chiffon",
    subtitle: "Fluffy · Fragrant",
    foodTypeTag: "Pandan cake",
    tasteTags: ["Sweet", "Fragrant", "Light"],
    tasteVector: { sweet: 7.5, spicy: 0, sour: 0.5, salty: 1.5, rich: 4.5, aromatic: 8 },
    dietaryFlags: ["halal", "pork_free", "beef_free", "vegetarian", "nut_free", "shellfish_free"],
    imageSource: ONBOARDING_FOOD_IMAGES.pandanCake,
  },
];

/** Filters the bundled Singapore food styles strictly to the user's dietary preferences. */
export function cravingArchetypesForDiet(dietaryFlags: readonly DietaryFlag[]): CravingArchetype[] {
  if (dietaryFlags.length === 0) return [...CRAVING_ARCHETYPES];
  return CRAVING_ARCHETYPES.filter((item) => matchesAllDietaryFlags(item, dietaryFlags));
}

/** Maps a craving archetype into a DishDetail shape for taste-vector + PreferenceV3 seeding. */
export function cravingArchetypeToDishDetail(item: CravingArchetype): DishDetail {
  return {
    id: item.id,
    venueId: "onboarding-style",
    buildingId: "onboarding-style",
    venueName: item.subtitle,
    unitNumber: "",
    floor: "",
    name: item.name,
    foodTypeTag: item.foodTypeTag,
    imageUrl: "",
    gallery: [],
    distanceMeters: 0,
    rating: 0,
    reviewCount: 0,
    price: 0,
    priceRange: "",
    tasteTags: item.tasteTags,
    tasteVector: item.tasteVector,
    tasteConfidence: 0.9,
    dietaryFlags: [...item.dietaryFlags],
    mustOrder: false,
    availabilityFlags: [],
    reviews: [],
  };
}
