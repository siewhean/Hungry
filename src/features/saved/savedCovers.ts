/** An item of a list, with or without progress: only its dish matters for the cover. */
export type CoverItem = { itemType: string; dishId?: string };

/**
 * The dishes of each list, for one batched read of their photos (never one per list). All of
 * them, since some dishes have no photo: four further down still make a cover of four.
 */
export function pickCoverDishIds(
  listIds: readonly string[],
  itemsByList: Readonly<Record<string, readonly CoverItem[] | undefined>>,
): { perList: Map<string, string[]>; dishIds: string[] } {
  const perList = new Map<string, string[]>();
  const all = new Set<string>();
  for (const listId of listIds) {
    const ids = [
      ...new Set(
        (itemsByList[listId] ?? [])
          .filter((item) => item.itemType !== "stall" && Boolean(item.dishId))
          .map((item) => item.dishId as string),
      ),
    ];
    perList.set(listId, ids);
    for (const id of ids) all.add(id);
  }
  return { perList, dishIds: [...all].sort() };
}

/**
 * Photo urls per list, in item order, skipping dishes that have no photo. A photo two dishes
 * share comes again only after the different ones.
 */
export function buildCoverPhotos(
  perList: ReadonlyMap<string, readonly string[]>,
  imageByDishId: ReadonlyMap<string, string>,
): Map<string, string[]> {
  const covers = new Map<string, string[]>();
  for (const [listId, dishIds] of perList) {
    const photos = dishIds.flatMap((id) => imageByDishId.get(id) ?? []);
    const repeats = photos.filter((uri, index) => photos.indexOf(uri) !== index);
    covers.set(listId, [...new Set(photos), ...repeats]);
  }
  return covers;
}
