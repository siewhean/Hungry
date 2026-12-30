import type { TextStyle } from "react-native";

/** Widens the tappable section titles (with a chevron) to a 44pt touch target. */
export const DISCOVER_TEXT_LINK_HIT_SLOP = { top: 16, bottom: 16, left: 12, right: 12 } as const;

export type DiscoverRailLayout = {
  contentGap: number;
  screenWidth: number;
};

export type DiscoverBiteCardVariant = "rating" | "topRated" | "price";

/** Canonical width for horizontal dish and stall rail cards across Home, Stall, and Dish pages. */
export function discoverRailCardWidth(screenWidth: number): number {
  return Math.round(Math.min(screenWidth * 0.43, 184));
}

/** Shared 5:4 (0.8) photo ratio used by Home's dish rail cards. */
export const DISCOVER_RAIL_IMAGE_RATIO = 0.8;

/** Canonical image height for horizontal dish and stall rail cards. */
export function discoverRailImageHeight(cardWidth: number): number {
  return Math.round(cardWidth * DISCOVER_RAIL_IMAGE_RATIO);
}

/** Prices in the body face with tabular figures, so a column of prices lines up and reads as text. */
export const HOME_PRICE_STYLE: Pick<TextStyle, "fontVariant"> = { fontVariant: ["tabular-nums"] };

/**
 * Sizes the real Home cards and their loading skeletons both read, so a placeholder takes exactly
 * the room the card will: change one here and both move together.
 */
export const FOOD_STYLE_BOWL_SIZE = 72;
export const FOOD_STYLE_ITEM_WIDTH = 88;
/**
 * The bowl sits in the middle of its wider tile, so the first bowl would start this far in from
 * the page margin. The row pulls back by this much to put the first bowl flush with the title.
 */
export const FOOD_STYLE_RAIL_INSET = (FOOD_STYLE_ITEM_WIDTH - FOOD_STYLE_BOWL_SIZE) / 2;
/** The round stall logo at the start of a stall row. */
export const STALL_ROW_THUMBNAIL_SIZE = 56;
/** The chevron at the end of a stall row. */
export const STALL_ROW_CHEVRON_SIZE = 20;

/** The popular-food button: a bowl, then a label that always reserves two lines. */
export function getFoodStyleButtonMetrics(theme: {
  spacing: { 1: number; 1.5: number };
  typography: { bodySmallBold: { fontSize: number } };
}) {
  const bowlSize = FOOD_STYLE_BOWL_SIZE;
  const labelGap = theme.spacing[1.5];
  const labelLineHeight = theme.typography.bodySmallBold.fontSize + theme.spacing[1];
  return {
    bowlSize,
    labelGap,
    labelLineHeight,
    buttonHeight: bowlSize + labelGap + labelLineHeight * 2,
  };
}

/**
 * Settles a sideways row of equal cards on a whole card: after a swipe the row stops with a card
 * flush at the page margin instead of one sliced by the screen edge, and at the end the last card
 * sits fully on screen with the page margin after it.
 */
export function railSnapProps(cardWidth: number, gap: number) {
  return {
    decelerationRate: "fast" as const,
    snapToAlignment: "start" as const,
    snapToInterval: cardWidth + gap,
  };
}
