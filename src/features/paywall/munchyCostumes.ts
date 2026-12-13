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

export interface NoodleCostumeDefinition {
  slug: NoodleCostumeSlug;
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
  /** Optional static preview image require() helper */
  previewImage?: ImageSourcePropType;
}

export const SINGAPORE_NOODLE_COLLECTION_01: readonly NoodleCostumeDefinition[] = [
  {
    slug: "laksa",
    name: "Laksa",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/laksa/laksa.riv") as number,
    frontAssetPath: "assets/rive/costumes/laksa/front.png",
    frontWebpPath: "assets/rive/costumes/laksa/front.webp",
    standaloneRivPath: "assets/rive/costumes/laksa/laksa.riv",
    previewDarkPath: "assets/rive/costumes/laksa/preview-dark.webp",
  },
  {
    slug: "hokkien-mee",
    name: "Hokkien Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/hokkien-mee/hokkien-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/hokkien-mee/front.png",
    frontWebpPath: "assets/rive/costumes/hokkien-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/hokkien-mee/hokkien-mee.riv",
    previewDarkPath: "assets/rive/costumes/hokkien-mee/preview-dark.webp",
  },
  {
    slug: "char-kway-teow",
    name: "Char Kway Teow",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/char-kway-teow/char-kway-teow.riv") as number,
    frontAssetPath: "assets/rive/costumes/char-kway-teow/front.png",
    frontWebpPath: "assets/rive/costumes/char-kway-teow/front.webp",
    standaloneRivPath: "assets/rive/costumes/char-kway-teow/char-kway-teow.riv",
    previewDarkPath: "assets/rive/costumes/char-kway-teow/preview-dark.webp",
  },
  {
    slug: "bak-chor-mee",
    name: "Bak Chor Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/bak-chor-mee/bak-chor-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/bak-chor-mee/front.png",
    frontWebpPath: "assets/rive/costumes/bak-chor-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/bak-chor-mee/bak-chor-mee.riv",
    previewDarkPath: "assets/rive/costumes/bak-chor-mee/preview-dark.webp",
  },
  {
    slug: "wanton-mee",
    name: "Wanton Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/wanton-mee/wanton-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/wanton-mee/front.png",
    frontWebpPath: "assets/rive/costumes/wanton-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/wanton-mee/wanton-mee.riv",
    previewDarkPath: "assets/rive/costumes/wanton-mee/preview-dark.webp",
  },
  {
    slug: "prawn-mee",
    name: "Prawn Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/prawn-mee/prawn-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/prawn-mee/front.png",
    frontWebpPath: "assets/rive/costumes/prawn-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/prawn-mee/prawn-mee.riv",
    previewDarkPath: "assets/rive/costumes/prawn-mee/preview-dark.webp",
  },
  {
    slug: "mee-rebus",
    name: "Mee Rebus",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-rebus/mee-rebus.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-rebus/front.png",
    frontWebpPath: "assets/rive/costumes/mee-rebus/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-rebus/mee-rebus.riv",
    previewDarkPath: "assets/rive/costumes/mee-rebus/preview-dark.webp",
  },
  {
    slug: "mee-siam",
    name: "Mee Siam",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-siam/mee-siam.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-siam/front.png",
    frontWebpPath: "assets/rive/costumes/mee-siam/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-siam/mee-siam.riv",
    previewDarkPath: "assets/rive/costumes/mee-siam/preview-dark.webp",
  },
  {
    slug: "mee-soto",
    name: "Mee Soto",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-soto/mee-soto.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-soto/front.png",
    frontWebpPath: "assets/rive/costumes/mee-soto/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-soto/mee-soto.riv",
    previewDarkPath: "assets/rive/costumes/mee-soto/preview-dark.webp",
  },
  {
    slug: "mee-goreng",
    name: "Mee Goreng",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/mee-goreng/mee-goreng.riv") as number,
    frontAssetPath: "assets/rive/costumes/mee-goreng/front.png",
    frontWebpPath: "assets/rive/costumes/mee-goreng/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-goreng/mee-goreng.riv",
    previewDarkPath: "assets/rive/costumes/mee-goreng/preview-dark.webp",
  },
  {
    slug: "lor-mee",
    name: "Lor Mee",
    collection: "singapore-noodle-01",
    rivSource: require("../../../assets/rive/costumes/lor-mee/lor-mee.riv") as number,
    frontAssetPath: "assets/rive/costumes/lor-mee/front.png",
    frontWebpPath: "assets/rive/costumes/lor-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/lor-mee/lor-mee.riv",
    previewDarkPath: "assets/rive/costumes/lor-mee/preview-dark.webp",
  },
  {
    slug: "fishball-noodles",
    name: "Fishball Noodles",
    collection: "singapore-noodle-01",
    rivSource:
      require("../../../assets/rive/costumes/fishball-noodles/fishball-noodles.riv") as number,
    frontAssetPath: "assets/rive/costumes/fishball-noodles/front.png",
    frontWebpPath: "assets/rive/costumes/fishball-noodles/front.webp",
    standaloneRivPath: "assets/rive/costumes/fishball-noodles/fishball-noodles.riv",
    previewDarkPath: "assets/rive/costumes/fishball-noodles/preview-dark.webp",
  },
];

export const NOODLE_COSTUME_BY_SLUG: Record<NoodleCostumeSlug, NoodleCostumeDefinition> =
  Object.fromEntries(SINGAPORE_NOODLE_COLLECTION_01.map((item) => [item.slug, item])) as Record<
    NoodleCostumeSlug,
    NoodleCostumeDefinition
  >;
