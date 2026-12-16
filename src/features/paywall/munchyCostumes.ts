import type { ImageSourcePropType } from "react-native";

import {
  COSTUME_UNLOCK_TARGET,
  SINGAPORE_NOODLE_COLLECTION_01_META,
  type NoodleCostumeMeta,
  type NoodleCostumeSlug,
} from "./munchyCostumeMeta";

// munchyCostumeMeta.ts is the one source for names, paths, match tokens and search words (it has no
// require() calls, so unlock logic and tests can use it). This file only adds the bundled assets.
export { COSTUME_UNLOCK_TARGET };
export type { NoodleCostumeSlug };

export const BASE_MUNCHY_RIV = require("../../../assets/rive/munchy.riv") as number;

export interface NoodleCostumeDefinition extends NoodleCostumeMeta {
  /** Compiled standalone .riv asset with embedded lossless shell & isCostumed=true */
  rivSource: number;
  /** Munchy wearing the costume on a dark tile (preview-dark.webp). */
  previewImage: ImageSourcePropType;
  /** The transparent costume shell (front.webp), for light backgrounds where a dark tile jars. */
  previewLightImage: ImageSourcePropType;
}

// Metro needs literal require() paths, so each costume's files are listed here by slug.
const COSTUME_ASSETS: Record<
  NoodleCostumeSlug,
  Pick<NoodleCostumeDefinition, "rivSource" | "previewImage" | "previewLightImage">
> = {
  laksa: {
    rivSource: require("../../../assets/rive/costumes/laksa/laksa.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/laksa/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/laksa/front.webp") as ImageSourcePropType,
  },
  "hokkien-mee": {
    rivSource: require("../../../assets/rive/costumes/hokkien-mee/hokkien-mee.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/hokkien-mee/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/hokkien-mee/front.webp") as ImageSourcePropType,
  },
  "char-kway-teow": {
    rivSource: require("../../../assets/rive/costumes/char-kway-teow/char-kway-teow.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/char-kway-teow/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/char-kway-teow/front.webp") as ImageSourcePropType,
  },
  "bak-chor-mee": {
    rivSource: require("../../../assets/rive/costumes/bak-chor-mee/bak-chor-mee.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/bak-chor-mee/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/bak-chor-mee/front.webp") as ImageSourcePropType,
  },
  "wanton-mee": {
    rivSource: require("../../../assets/rive/costumes/wanton-mee/wanton-mee.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/wanton-mee/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/wanton-mee/front.webp") as ImageSourcePropType,
  },
  "prawn-mee": {
    rivSource: require("../../../assets/rive/costumes/prawn-mee/prawn-mee.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/prawn-mee/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/prawn-mee/front.webp") as ImageSourcePropType,
  },
  "mee-rebus": {
    rivSource: require("../../../assets/rive/costumes/mee-rebus/mee-rebus.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/mee-rebus/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/mee-rebus/front.webp") as ImageSourcePropType,
  },
  "mee-siam": {
    rivSource: require("../../../assets/rive/costumes/mee-siam/mee-siam.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/mee-siam/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/mee-siam/front.webp") as ImageSourcePropType,
  },
  "mee-soto": {
    rivSource: require("../../../assets/rive/costumes/mee-soto/mee-soto.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/mee-soto/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/mee-soto/front.webp") as ImageSourcePropType,
  },
  "mee-goreng": {
    rivSource: require("../../../assets/rive/costumes/mee-goreng/mee-goreng.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/mee-goreng/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/mee-goreng/front.webp") as ImageSourcePropType,
  },
  "lor-mee": {
    rivSource: require("../../../assets/rive/costumes/lor-mee/lor-mee.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/lor-mee/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/lor-mee/front.webp") as ImageSourcePropType,
  },
  "fishball-noodles": {
    rivSource:
      require("../../../assets/rive/costumes/fishball-noodles/fishball-noodles.riv") as number,
    previewImage:
      require("../../../assets/rive/costumes/fishball-noodles/preview-dark.webp") as ImageSourcePropType,
    previewLightImage:
      require("../../../assets/rive/costumes/fishball-noodles/front.webp") as ImageSourcePropType,
  },
};

export const SINGAPORE_NOODLE_COLLECTION_01: readonly NoodleCostumeDefinition[] =
  SINGAPORE_NOODLE_COLLECTION_01_META.map((meta) => ({ ...meta, ...COSTUME_ASSETS[meta.slug] }));

export const NOODLE_COSTUME_BY_SLUG: Record<NoodleCostumeSlug, NoodleCostumeDefinition> =
  Object.fromEntries(SINGAPORE_NOODLE_COLLECTION_01.map((item) => [item.slug, item])) as Record<
    NoodleCostumeSlug,
    NoodleCostumeDefinition
  >;

/** The preview that suits the current theme. */
export function costumePreviewFor(
  costume: NoodleCostumeDefinition,
  colorScheme: "light" | "dark",
): ImageSourcePropType {
  return colorScheme === "dark" ? costume.previewImage : costume.previewLightImage;
}
