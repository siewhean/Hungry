import type { DishDetail } from "@/types/domain";

export type PinnedMenuBrowseState = {
  key: string;
  ids: string[];
  hadPhotos: boolean;
  hasSections: boolean;
};

export const INITIAL_PINNED_MENU_BROWSE_STATE: PinnedMenuBrowseState = {
  key: "",
  ids: [],
  hadPhotos: false,
  hasSections: false,
};

/**
 * Puts each section's dishes in one run, sections in the order they first appear. The stall's picks
 * sort ahead of the sections, so without this a pick's section would show its heading twice.
 */
function keepSectionsTogether(
  dishes: readonly DishDetail[],
  sectionOf: (dish: DishDetail) => string,
  firstSection?: string,
): DishDetail[] {
  const bySection = new Map<string, DishDetail[]>();
  if (firstSection !== undefined) bySection.set(firstSection, []);
  for (const dish of dishes) {
    const section = sectionOf(dish);
    const items = bySection.get(section);
    if (items) items.push(dish);
    else bySection.set(section, [dish]);
  }
  return [...bySection.values()].flat();
}

/**
 * Keeps already-shown menu cards in their exact rendered order while new pages load
 * during scroll, appending newly arrived dishes strictly after existing ones.
 * Resets whenever `menuOrderKey` (stall, category, dietary filter, query, or reload) changes.
 */
export function mergeStableMenuOrder(
  dishes: readonly DishDetail[],
  sortedDishes: readonly DishDetail[],
  pinned: PinnedMenuBrowseState,
  menuOrderKey: string,
  hasPhotos: boolean,
  hasSections: boolean,
  sectionByDishId: Readonly<Record<string, string | undefined>> = {},
): {
  ordered: DishDetail[];
  nextPinned: PinnedMenuBrowseState;
  showMenuPhotos: boolean;
  showMenuSections: boolean;
} {
  const sectionOf = (dish: DishDetail) => sectionByDishId[dish.id] ?? "";
  if (pinned.key !== menuOrderKey || pinned.ids.length === 0) {
    const ordered = keepSectionsTogether(sortedDishes, sectionOf);
    return {
      ordered,
      nextPinned: {
        key: menuOrderKey,
        ids: ordered.map((dish) => dish.id),
        hadPhotos: hasPhotos,
        hasSections,
      },
      showMenuPhotos: hasPhotos,
      showMenuSections: hasSections,
    };
  }

  const byId = new Map(dishes.map((dish) => [dish.id, dish]));
  const retained: DishDetail[] = [];
  const seen = new Set<string>();
  for (const id of pinned.ids) {
    const dish = byId.get(id);
    if (dish) {
      retained.push(dish);
      seen.add(id);
    }
  }

  // New dishes of the section on screen last come first, so they join it without a second heading.
  const lastShown = retained[retained.length - 1];
  const appended = keepSectionsTogether(
    sortedDishes.filter((dish) => !seen.has(dish.id)),
    sectionOf,
    lastShown ? sectionOf(lastShown) : undefined,
  );
  const ordered = [...retained, ...appended];
  return {
    ordered,
    nextPinned: {
      key: menuOrderKey,
      ids: ordered.map((dish) => dish.id),
      hadPhotos: pinned.hadPhotos,
      hasSections: pinned.hasSections,
    },
    showMenuPhotos: pinned.hadPhotos,
    showMenuSections: pinned.hasSections,
  };
}

/**
 * Groups visible menu dishes into contiguous section runs so newly paged dishes
 * never insert cards into an earlier section above the diner's scroll position.
 * A section that comes back further down reads "More Drinks" instead of the same heading again.
 */
export function groupVisibleMenuSections(
  visibleDishes: readonly DishDetail[],
  categoryByDishId: Readonly<Record<string, string | undefined>>,
): { title: string; heading: string; items: DishDetail[] }[] | null {
  const groups: { title: string; heading: string; items: DishDetail[] }[] = [];
  const shown = new Set<string>();
  for (const dish of visibleDishes) {
    const title = categoryByDishId[dish.id] ?? "Other";
    const last = groups[groups.length - 1];
    if (last && last.title === title) {
      last.items.push(dish);
    } else {
      groups.push({ title, heading: shown.has(title) ? `More ${title}` : title, items: [dish] });
      shown.add(title);
    }
  }
  return groups.length > 0 ? groups : null;
}

/** Splits dishes into fixed-size rows so paired grid cards can stretch to equal height. */
export function chunkMenuGridRows(dishes: readonly DishDetail[], columns: number): DishDetail[][] {
  if (columns <= 1) return dishes.map((dish) => [dish]);
  const rows: DishDetail[][] = [];
  for (let index = 0; index < dishes.length; index += columns) {
    rows.push(dishes.slice(index, index + columns));
  }
  return rows;
}
