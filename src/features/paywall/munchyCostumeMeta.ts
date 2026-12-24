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

export interface NoodleCostumeMeta {
  slug: NoodleCostumeSlug;
  name: string;
  collection: "singapore-noodle-01";
  frontAssetPath: string;
  frontWebpPath: string;
  standaloneRivPath: string;
  previewDarkPath: string;
  matchTokens: readonly string[];
  searchQuery: string;
}

export const SINGAPORE_NOODLE_COLLECTION_01_META: readonly NoodleCostumeMeta[] = [
  {
    slug: "laksa",
    name: "Laksa",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/laksa/front.png",
    frontWebpPath: "assets/rive/costumes/laksa/front.webp",
    standaloneRivPath: "assets/rive/costumes/laksa/laksa.riv",
    previewDarkPath: "assets/rive/costumes/laksa/preview-dark.webp",
    matchTokens: ["laksa", "katong laksa", "curry laksa", "assam laksa"],
    searchQuery: "Laksa",
  },
  {
    slug: "hokkien-mee",
    name: "Hokkien Mee",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/hokkien-mee/front.png",
    frontWebpPath: "assets/rive/costumes/hokkien-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/hokkien-mee/hokkien-mee.riv",
    previewDarkPath: "assets/rive/costumes/hokkien-mee/preview-dark.webp",
    matchTokens: ["hokkien mee", "hokkien prawn mee", "fried prawn noodle", "fried hokkien"],
    searchQuery: "Hokkien Mee",
  },
  {
    slug: "char-kway-teow",
    name: "Char Kway Teow",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/char-kway-teow/front.png",
    frontWebpPath: "assets/rive/costumes/char-kway-teow/front.webp",
    standaloneRivPath: "assets/rive/costumes/char-kway-teow/char-kway-teow.riv",
    previewDarkPath: "assets/rive/costumes/char-kway-teow/preview-dark.webp",
    matchTokens: ["char kway teow", "char kway tiao", "ckt", "fried kway teow"],
    searchQuery: "Char Kway Teow",
  },
  {
    slug: "bak-chor-mee",
    name: "Bak Chor Mee",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/bak-chor-mee/front.png",
    frontWebpPath: "assets/rive/costumes/bak-chor-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/bak-chor-mee/bak-chor-mee.riv",
    previewDarkPath: "assets/rive/costumes/bak-chor-mee/preview-dark.webp",
    matchTokens: ["bak chor mee", "bcm", "minced meat noodle", "mushroom minced meat"],
    searchQuery: "Bak Chor Mee",
  },
  {
    slug: "wanton-mee",
    name: "Wanton Mee",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/wanton-mee/front.png",
    frontWebpPath: "assets/rive/costumes/wanton-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/wanton-mee/wanton-mee.riv",
    previewDarkPath: "assets/rive/costumes/wanton-mee/preview-dark.webp",
    matchTokens: ["wanton mee", "wonton mee", "wanton noodle", "wonton noodle"],
    searchQuery: "Wanton Mee",
  },
  {
    slug: "prawn-mee",
    name: "Prawn Mee",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/prawn-mee/front.png",
    frontWebpPath: "assets/rive/costumes/prawn-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/prawn-mee/prawn-mee.riv",
    previewDarkPath: "assets/rive/costumes/prawn-mee/preview-dark.webp",
    matchTokens: ["prawn mee", "prawn noodle", "har mee", "hae mee"],
    searchQuery: "Prawn Mee",
  },
  {
    slug: "mee-rebus",
    name: "Mee Rebus",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/mee-rebus/front.png",
    frontWebpPath: "assets/rive/costumes/mee-rebus/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-rebus/mee-rebus.riv",
    previewDarkPath: "assets/rive/costumes/mee-rebus/preview-dark.webp",
    matchTokens: ["mee rebus", "mi rebus"],
    searchQuery: "Mee Rebus",
  },
  {
    slug: "mee-siam",
    name: "Mee Siam",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/mee-siam/front.png",
    frontWebpPath: "assets/rive/costumes/mee-siam/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-siam/mee-siam.riv",
    previewDarkPath: "assets/rive/costumes/mee-siam/preview-dark.webp",
    matchTokens: ["mee siam", "mi siam"],
    searchQuery: "Mee Siam",
  },
  {
    slug: "mee-soto",
    name: "Mee Soto",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/mee-soto/front.png",
    frontWebpPath: "assets/rive/costumes/mee-soto/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-soto/mee-soto.riv",
    previewDarkPath: "assets/rive/costumes/mee-soto/preview-dark.webp",
    matchTokens: ["mee soto", "soto ayam", "mi soto"],
    searchQuery: "Mee Soto",
  },
  {
    slug: "mee-goreng",
    name: "Mee Goreng",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/mee-goreng/front.png",
    frontWebpPath: "assets/rive/costumes/mee-goreng/front.webp",
    standaloneRivPath: "assets/rive/costumes/mee-goreng/mee-goreng.riv",
    previewDarkPath: "assets/rive/costumes/mee-goreng/preview-dark.webp",
    matchTokens: ["mee goreng", "maggi goreng", "mi goreng"],
    searchQuery: "Mee Goreng",
  },
  {
    slug: "lor-mee",
    name: "Lor Mee",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/lor-mee/front.png",
    frontWebpPath: "assets/rive/costumes/lor-mee/front.webp",
    standaloneRivPath: "assets/rive/costumes/lor-mee/lor-mee.riv",
    previewDarkPath: "assets/rive/costumes/lor-mee/preview-dark.webp",
    matchTokens: ["lor mee", "luo mian"],
    searchQuery: "Lor Mee",
  },
  {
    slug: "fishball-noodles",
    name: "Fishball Noodles",
    collection: "singapore-noodle-01",
    frontAssetPath: "assets/rive/costumes/fishball-noodles/front.png",
    frontWebpPath: "assets/rive/costumes/fishball-noodles/front.webp",
    standaloneRivPath: "assets/rive/costumes/fishball-noodles/fishball-noodles.riv",
    previewDarkPath: "assets/rive/costumes/fishball-noodles/preview-dark.webp",
    matchTokens: [
      "fishball noodle",
      "fish ball noodle",
      "fishball mee",
      "fish ball mee",
      "fishball kway teow",
      "fish ball kway teow",
      "fishball mee pok",
      "fishball soup",
      "fish ball soup",
    ],
    searchQuery: "Fishball Noodles",
  },
];

export const NOODLE_COSTUME_META_BY_SLUG: Record<NoodleCostumeSlug, NoodleCostumeMeta> =
  Object.fromEntries(
    SINGAPORE_NOODLE_COLLECTION_01_META.map((item) => [item.slug, item]),
  ) as Record<NoodleCostumeSlug, NoodleCostumeMeta>;
