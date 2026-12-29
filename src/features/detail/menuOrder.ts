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
): {
  ordered: DishDetail[];
  nextPinned: PinnedMenuBrowseState;
  showMenuPhotos: boolean;
  showMenuSections: boolean;
} {
  if (pinned.key !== menuOrderKey || pinned.ids.length === 0) {
    return {
      ordered: [...sortedDishes],
      nextPinned: {
        key: menuOrderKey,
        ids: sortedDishes.map((dish) => dish.id),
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

  const appended = sortedDishes.filter((dish) => !seen.has(dish.id));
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
 */
export function groupVisibleMenuSections(
  visibleDishes: readonly DishDetail[],
  categoryByDishId: Readonly<Record<string, string | undefined>>,
): { title: string; items: DishDetail[] }[] | null {
  const groups: { title: string; items: DishDetail[] }[] = [];
  for (const dish of visibleDishes) {
    const title = categoryByDishId[dish.id] ?? "Other";
    const last = groups[groups.length - 1];
    if (last && last.title === title) {
      last.items.push(dish);
    } else {
      groups.push({ title, items: [dish] });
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
