import { getDishSection } from "@/features/merchant/menuSections";
import type { DishDetail } from "@/types/domain";

export const ALL_MENU_CATEGORY = "All";
export const OTHER_MENU_SECTION = "Other";
export const ADD_ONS_CATEGORY = "Add-ons";

/**
 * Returns the actual menu section header on a dish (`section:<Name>` in `availabilityFlags`),
 * or undefined when the dish has no extracted/merchant menu section.
 */
export function getMenuSection(dish: DishDetail): string | undefined {
  return getDishSection(dish.availabilityFlags);
}

/**
 * Compatibility helper: returns the dish's actual menu section header, never guessing
 * preset categories like "Chicken", "Seafood", or "Rice" from the dish name.
 */
export function inferDishCategory(dish: DishDetail): string {
  return getMenuSection(dish) ?? "";
}

/** Orders menu sections by their appearance on the menu, keeping "Other" last. */
export function compareMenuCategories(
  left: string,
  right: string,
  sectionOrder?: readonly string[],
): number {
  if (left === right) return 0;
  if (left === OTHER_MENU_SECTION) return 1;
  if (right === OTHER_MENU_SECTION) return -1;
  if (sectionOrder && sectionOrder.length > 0) {
    const leftIdx = sectionOrder.indexOf(left);
    const rightIdx = sectionOrder.indexOf(right);
    if (leftIdx !== -1 && rightIdx !== -1) return leftIdx - rightIdx;
    if (leftIdx !== -1) return -1;
    if (rightIdx !== -1) return 1;
  }
  return left.localeCompare(right);
}

export interface ExtractedMenuSections {
  /** Unique actual menu sections in menu appearance order (+ "Other" if mixed with unsectioned dishes). */
  sections: string[];
  /** Maps dish.id -> section title (or undefined when the menu has no sections at all). */
  sectionByDishId: Record<string, string | undefined>;
  /** True when at least one dish carries an actual menu section header. */
  hasSections: boolean;
}

/**
 * Extracts actual menu sections from the stall's dishes without inventing preset
 * categories. When at least one dish has a real `section:<Name>` header, unsectioned
 * dishes on that same menu are grouped under "Other".
 */
export function extractMenuSections(dishes: readonly DishDetail[]): ExtractedMenuSections {
  const seen = new Map<string, string>();
  const rawByDishId: Record<string, string | undefined> = {};
  let hasAnySection = false;
  let hasUnsectioned = false;

  for (const dish of dishes) {
    const section = getMenuSection(dish);
    if (section) {
      hasAnySection = true;
      const key = section.toLowerCase();
      const canonical = seen.get(key) ?? section;
      if (!seen.has(key)) seen.set(key, section);
      rawByDishId[dish.id] = canonical;
    } else {
      hasUnsectioned = true;
    }
  }

  if (!hasAnySection) {
    return {
      sections: [],
      sectionByDishId: {},
      hasSections: false,
    };
  }

  const sections = Array.from(seen.values());
  const sectionByDishId: Record<string, string | undefined> = {};
  for (const dish of dishes) {
    sectionByDishId[dish.id] = rawByDishId[dish.id] ?? OTHER_MENU_SECTION;
  }
  if (hasUnsectioned) {
    sections.push(OTHER_MENU_SECTION);
  }

  return {
    sections,
    sectionByDishId,
    hasSections: true,
  };
}
