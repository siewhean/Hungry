import type { ImageSourcePropType } from "react-native";

export type NoodleCostumeSlug =
  | "laksa"
  | "hokkien-mee"
  | "char-kway-teow"
  | "bak-chor-mee"
  | "wanton-mee"
  | "prawn-mee"
  | "mee-rebus"
  | "mee-siam"
  | "mee-soto"
  | "mee-goreng"
  | "lor-mee"
  | "fishball-noodles";

export const COSTUME_UNLOCK_TARGET = 20;

export const BASE_MUNCHY_RIV = require("../../../assets/rive/munchy.riv") as number;
export const BASE_MUNCHY_PREVIEW =
  require("../../../assets/rive/munchy_reference_happy.webp") as ImageSourcePropType;

export interface NoodleCostumeDefinition {
  slug: NoodleCostumeSlug;
  /** 1-based costume index inside unified munchy.riv (`costumeIndex` ViewModel input) */
  costumeIndex: number;
  name: string;
  collection: "singapore-noodle-01";
  /** Compiled standalone .riv asset with embedded lossless shell & isCostumed=true */
  rivSource: number;
  /** Relative path to lossless 1024x1024 PNG shell for dynamic MunchyMascot swapping */
  frontAssetPath: string;
  /** Relative path to lossless 1024x1024 WebP shell */
  frontWebpPath: string;
  /** Relative path to compiled standalone .riv (after running scripts/build-munchy-costumes.sh) */
  standaloneRivPath: string;
  /** Relative path to dark-mode preview thumbnail */
  previewDarkPath: string;
  /** Static preview image require() helper */
  previewImage: ImageSourcePropType;
  /** Dish name / category / tag tokens (case-insensitive) that count toward the 20-distinct-dish unlock */
  matchTokens: readonly string[];
  /** Search query for "Find <Dish> nearby" */
  searchQuery: string;
}

export const SINGAPORE_NOODLE_COLLECTION_01: readonly NoodleCostumeDefinition[] = [
  {
    slug: "laksa",
    costumeIndex: 1,
    name: "Laksa",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/laksa/laksa.riv") as number,
    frontAssetPath: "assets/rive/costumes/laksa/front.png",
    frontWebpPath: "assets/rive/costumes/laksa/front.webp",
    standaloneRivPath: "assets/rive/costumes/laksa/laksa.riv",
    previewDarkPath: "assets/rive/costumes/laksa/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/laksa/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["laksa", "katong laksa", "curry laksa", "assam laksa"],
    searchQuery: "Laksa",
  },
  {
    slug: "hokkien-mee",
    costumeIndex: 2,
    name: "Hokkien Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/hokkien-mee/hokkien-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/hokkien-mee/front.png",
    frontWebpPath: "assets/rive/costumes/hokkien-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/hokkien-mee/hokkien-mee.riv",
    previewDarkPath: "assets/rive/costumes/hokkien-mee/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/hokkien-mee/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["hokkien mee", "hokkien prawn mee", "fried prawn noodle", "fried hokkien"],
    searchQuery: "Hokkien Mee",
  },
  {
    slug: "char-kway-teow",
    costumeIndex: 3,
    name: "Char Kway Teow",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/char-kway-teow/char-kway-teow.riv") as number,
    frontAssetPath: "assets/rive/costumes/char-kway-teow/front.png",
    frontWebpPath: "assets/rive/costumes/char-kway-teow/front.webp",
    standaloneRivPath: "assets/rive/costumes/char-kway-teow/char-kway-teow.riv",
    previewDarkPath: "assets/rive/costumes/char-kway-teow/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/char-kway-teow/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["char kway teow", "char kway tiao", "ckt", "fried kway teow"],
    searchQuery: "Char Kway Teow",
  },
  {
    slug: "bak-chor-mee",
    costumeIndex: 4,
    name: "Bak Chor Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/bak-chor-mee/bak-chor-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/bak-chor-mee/front.png",
    frontWebpPath: "assets/rive/costumes/bak-chor-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/bak-chor-mee/bak-chor-mee.riv",
    previewDarkPath: "assets/rive/costumes/bak-chor-mee/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/bak-chor-mee/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["bak chor mee", "bcm", "minced meat noodle", "mushroom minced meat"],
    searchQuery: "Bak Chor Mee",
  },
  {
    slug: "wanton-mee",
    costumeIndex: 5,
    name: "Wanton Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/wanton-mee/wanton-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/wanton-mee/front.png",
    frontWebpPath: "assets/rive/costumes/wanton-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/wanton-mee/wanton-mee.riv",
    previewDarkPath: "assets/rive/costumes/wanton-mee/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/wanton-mee/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["wanton mee", "wonton mee", "wanton noodle", "wonton noodle"],
    searchQuery: "Wanton Mee",
  },
  {
    slug: "prawn-mee",
    costumeIndex: 6,
    name: "Prawn Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/prawn-mee/prawn-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/prawn-mee/front.png",
    frontWebpPath: "assets/rive/costumes/prawn-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/prawn-mee/prawn-mee.riv",
    previewDarkPath: "assets/rive/costumes/prawn-mee/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/prawn-mee/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["prawn mee", "prawn noodle", "har mee", "hae mee"],
    searchQuery: "Prawn Mee",
  },
  {
    slug: "mee-rebus",
    costumeIndex: 7,
    name: "Mee Rebus",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-rebus/mee-rebus.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-rebus/front.png",
    frontWebpPath: "assets/rive/costumes/mee-rebus/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-rebus/mee-rebus.riv",
    previewDarkPath: "assets/rive/costumes/mee-rebus/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/mee-rebus/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["mee rebus", "mi rebus"],
    searchQuery: "Mee Rebus",
  },
  {
    slug: "mee-siam",
    costumeIndex: 8,
    name: "Mee Siam",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-siam/mee-siam.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-siam/front.png",
    frontWebpPath: "assets/rive/costumes/mee-siam/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-siam/mee-siam.riv",
    previewDarkPath: "assets/rive/costumes/mee-siam/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/mee-siam/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["mee siam", "mi siam"],
    searchQuery: "Mee Siam",
  },
  {
    slug: "mee-soto",
    costumeIndex: 9,
    name: "Mee Soto",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-soto/mee-soto.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-soto/front.png",
    frontWebpPath: "assets/rive/costumes/mee-soto/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-soto/mee-soto.riv",
    previewDarkPath: "assets/rive/costumes/mee-soto/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/mee-soto/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["mee soto", "soto ayam", "mi soto"],
    searchQuery: "Mee Soto",
  },
  {
    slug: "mee-goreng",
    costumeIndex: 10,
    name: "Mee Goreng",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-goreng/mee-goreng.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-goreng/front.png",
    frontWebpPath: "assets/rive/costumes/mee-goreng/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-goreng/mee-goreng.riv",
    previewDarkPath: "assets/rive/costumes/mee-goreng/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/mee-goreng/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["mee goreng", "maggi goreng", "mi goreng"],
    searchQuery: "Mee Goreng",
  },
  {
    slug: "lor-mee",
    costumeIndex: 11,
    name: "Lor Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/lor-mee/lor-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/lor-mee/front.png",
    frontWebpPath: "assets/rive/costumes/lor-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/lor-mee/lor-mee.riv",
    previewDarkPath: "assets/rive/costumes/lor-mee/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/lor-mee/preview-dark.webp") as ImageSourcePropType,
    matchTokens: ["lor mee", "luo mian"],
    searchQuery: "Lor Mee",
  },
  {
    slug: "fishball-noodles",
    costumeIndex: 12,
    name: "Fishball Noodles",
    collection: "singapore-noodle-01",
    rivSource:
      require("../../../assets/rive/costumes/fishball-noodles/fishball-noodles.riv") as number,
    frontAssetPath: "assets/rive/costumes/fishball-noodles/front.png",
    frontWebpPath: "assets/rive/costumes/fishball-noodles/front.webp",
    standaloneRivPath: "assets/rive/costumes/fishball-noodles/fishball-noodles.riv",
    previewDarkPath: "assets/rive/costumes/fishball-noodles/preview-dark.webp",
    previewImage:
      require("../../../assets/rive/costumes/fishball-noodles/preview-dark.webp") as ImageSourcePropType,
    matchTokens: [
      "fishball noodle",
      "fish ball noodle",
      "fishball mee",
      "fishball kway teow",
      "fishball mee pok",
    ],
    searchQuery: "Fishball Noodles",
  },
];

export const NOODLE_COSTUME_BY_SLUG: Record<NoodleCostumeSlug, NoodleCostumeDefinition> =
  Object.fromEntries(SINGAPORE_NOODLE_COLLECTION_01.map((item) => [item.slug, item])) as Record<
    NoodleCostumeSlug,
    NoodleCostumeDefinition
  >;
