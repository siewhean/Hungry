import type { ImageSourcePropType } from "react-native";

import { BAO_LOOKS, isValidBaoLook, type BaoLookSlug } from "@/features/mascot/baoLooks";

export { BAO_LOOKS, isValidBaoLook, type BaoLookSlug };

export interface BaoLookMeta {
  slug: BaoLookSlug;
  name: string;
  fullName: string;
  tagline: string;
  riveAsset: number;
  stillAsset: ImageSourcePropType;
}

export const BAO_LOOK_META: Record<BaoLookSlug, BaoLookMeta> = {
  classic: {
    slug: "classic",
    name: "Classic",
    fullName: "Classic Bao",
    tagline: "Warm steamed bao with signature blush",
    riveAsset: require("../../../assets/rive/bao/bao-classic.riv") as number,
    stillAsset: require("../../../assets/rive/bao/bao-classic.png") as ImageSourcePropType,
  },
  burger: {
    slug: "burger",
    name: "Burger",
    fullName: "Burger Bao",
    tagline: "Sesame bun, cheese & crisp lettuce",
    riveAsset: require("../../../assets/rive/bao/bao-burger.riv") as number,
    stillAsset: require("../../../assets/rive/bao/bao-burger.png") as ImageSourcePropType,
  },
  sushi: {
    slug: "sushi",
    name: "Sushi",
    fullName: "Sushi Bao",
    tagline: "Nori wrap & salmon nigiri topper",
    riveAsset: require("../../../assets/rive/bao/bao-sushi.riv") as number,
    stillAsset: require("../../../assets/rive/bao/bao-sushi.png") as ImageSourcePropType,
  },
  dumpling: {
    slug: "dumpling",
    name: "Dumpling",
    fullName: "Dumpling Bao",
    tagline: "Pleated gyoza crown & golden sear",
    riveAsset: require("../../../assets/rive/bao/bao-dumpling.riv") as number,
    stillAsset: require("../../../assets/rive/bao/bao-dumpling.png") as ImageSourcePropType,
  },
  taco: {
    slug: "taco",
    name: "Taco",
    fullName: "Taco Bao",
    tagline: "Crunchy shell & fiesta toppings",
    riveAsset: require("../../../assets/rive/bao/bao-taco.riv") as number,
    stillAsset: require("../../../assets/rive/bao/bao-taco.png") as ImageSourcePropType,
  },
};

export const BAO_LOOK_LIST: readonly BaoLookMeta[] = BAO_LOOKS.map((slug) => BAO_LOOK_META[slug]);
