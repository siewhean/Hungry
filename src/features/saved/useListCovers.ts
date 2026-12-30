import { useEffect, useMemo, useState } from "react";

import { buildCoverPhotos, pickCoverDishIds, type CoverItem } from "@/features/saved/savedCovers";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import { usePortfolioStore } from "@/store/usePortfolioStore";

type ItemsByList = Readonly<Record<string, readonly CoverItem[] | undefined>>;

/**
 * Cover photos for lists whose items are already loaded: one `getItemDetails` for the photos of
 * their dishes. Reads the server, not the local catalog cache, which is empty for most
 * dishes in production. A failed read leaves the covers empty (the tile shows its placeholder)
 * and is reported.
 */
export function useItemCovers(
  listIds: readonly string[],
  itemsByList: ItemsByList,
): ReadonlyMap<string, string[]> {
  const key = listIds.join(",");
  const [images, setImages] = useState<ReadonlyMap<string, string>>(new Map());

  const picked = useMemo(
    () => pickCoverDishIds(listIds, itemsByList),
    // listIds is read through its key.

    [itemsByList, key],
  );
  const dishKey = picked.dishIds.join(",");

  useEffect(() => {
    if (dishKey === "") return undefined;
    let active = true;
    getHungryService()
      .discovery.getItemDetails({ dishIds: dishKey.split(","), stallIds: [] })
      .then((rows) => {
        if (!active) return;
        const byId = new Map<string, string>();
        for (const row of rows) if (row.dishId && row.imageUrl) byId.set(row.dishId, row.imageUrl);
        setImages(byId);
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "Favourites", action: "load_list_covers" });
      });
    return () => {
      active = false;
    };
  }, [dishKey]);

  return useMemo(() => buildCoverPhotos(picked.perList, images), [images, picked.perList]);
}

/** Cover photos for portfolios: the items of every list in one read, then their photos. */
export function useListCovers(listIds: readonly string[]): ReadonlyMap<string, string[]> {
  const itemsByList = usePortfolioStore((state) => state.items);
  const loadItemsForPortfolios = usePortfolioStore((state) => state.loadItemsForPortfolios);
  const key = listIds.join(",");

  useEffect(() => {
    if (key === "") return;
    loadItemsForPortfolios(key.split(",")).catch((error: unknown) =>
      reportError(error, { screen: "Favourites", action: "load_list_items" }),
    );
  }, [key, loadItemsForPortfolios]);

  return useItemCovers(listIds, itemsByList);
}
