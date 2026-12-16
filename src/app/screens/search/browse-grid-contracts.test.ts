import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function read(relativePath: string): string {
  return readFileSync(path.join(root, relativePath), "utf8");
}

test("Browse Dishes and Stalls page the active catalog service with a loading state", () => {
  const source = read("src/app/screens/search/SearchResultsScreen.tsx");

  assert.match(source, /const service = getCatalogRawService\(\)/);
  assert.match(source, /export function BrowseStallsScreen\(\)/);
  assert.match(source, /return <RawCatalogBrowseGrid mode="stalls" \/>/);
  assert.match(source, /return <RawCatalogBrowseGrid mode="dishes" \/>/);
  assert.match(source, /<ActivityIndicator color=\{palette\.orange\}/);
  assert.match(
    source,
    /const loadingLabel = mode === "dishes" \? "Finding dishes" : "Finding stalls"/,
  );
  assert.match(source, /accessibilityLabel=\{loadingLabel\}/);
  // Both load-more triggers go through one guarded callback, and loadPage's gate drops a second
  // read of the page already in flight.
  assert.match(source, /onEndReached=\{requestNextPage\}/);
  assert.match(
    source,
    /const requestNextPage = useCallback\(\(\) => \{\s*if \(nextCursor && !isLoadingMore && !isLoading && !loadMoreFailed\)/,
  );
  assert.match(source, /pageGateRef\.current\.tryStart\(version, cursor\)/);
});

test("Browse grid cards open the matching catalog record", () => {
  const source = read("src/app/screens/search/SearchResultsScreen.tsx");

  assert.match(
    source,
    /navigation\.navigate\("CatalogRawDetail", \{\s*kind: openedMode === "dishes" \? "dish" : "venue",\s*id: item\.id,/,
  );
  // A stall card shows its best cleared dish photo (stallCardImage); a dish card shows its own.
  assert.match(source, /stallCardImage\(stall\) : item\.imageUrl/);
});

test("Two-column image grids cycle images every four seconds with page-scoped slide sets", () => {
  const cyclingImage = read("src/components/discover/CyclingGridImage.tsx");
  const quickBites = read("src/app/screens/discover/QuickBitesScreen.tsx");
  // The menu tiles moved out of the screen into StallMenuDish; read both together.
  const stallDetail = [
    read("src/app/screens/detail/StallDetailScreen.tsx"),
    read("src/components/stall/StallMenuDish.tsx"),
  ].join("\n");

  assert.match(cyclingImage, /const DEFAULT_CYCLE_MS = 4000/);
  assert.match(cyclingImage, /<ScrollView[\s\S]*horizontal[\s\S]*pagingEnabled/);
  assert.match(cyclingImage, /scrollRef\.current\?\.scrollTo/);
  assert.match(cyclingImage, /const onActiveIndexChangeRef = useRef\(onActiveIndexChange\)/);
  assert.match(cyclingImage, /onActiveIndexChangeRef\.current = onActiveIndexChange/);
  assert.match(cyclingImage, /onActiveIndexChangeRef\.current\?\.\(normalizedIndex\)/);
  assert.match(cyclingImage, /measureInWindow/);
  assert.match(cyclingImage, /isFullyVisible/);
  assert.match(cyclingImage, /onMomentumScrollEnd=\{handleScrollEnd\}/);
  assert.match(cyclingImage, /onScrollBeginDrag=\{handleScrollBeginDrag\}/);
  assert.match(cyclingImage, /onScrollEndDrag=\{handleScrollEndDrag\}/);

  // A tile cycles only its own dish's photos and always opens that dish.
  assert.match(quickBites, /getQuickBiteImageUrls/);
  assert.doesNotMatch(quickBites, /candidate\.venueId !== item\.venueId/);
  assert.match(quickBites, /itemVisiblePercentThreshold: 100/);
  // Visibility reaches cells through extraData so renderItem stays stable.
  assert.match(quickBites, /extraData=\{fullyVisibleBiteIds\}/);
  assert.match(quickBites, /isAutoCycleActive=\{Boolean\(extraData\?\.has\(item\.id\)\)\}/);
  assert.match(
    quickBites,
    /<CyclingGridImage[\s\S]*cycleMs=\{CYCLING_GRID_IMAGE_INTERVAL_MS\}[\s\S]*isAutoCycleActive=\{isAutoCycleActive\}/,
  );
  assert.match(
    quickBites,
    /navigation\.navigate\("DishDetail", \{ dishId: activeItem\.dishId, source: "quick_bites" }\)/,
  );

  assert.match(stallDetail, /getStallDishPhotos/);
  assert.match(stallDetail, /\[dish\.imageUrl, \.\.\.\(dish\.gallery \?\? \[\]\)\]/);
  assert.doesNotMatch(
    stallDetail,
    /getStallDishCycleSlides|activeDish\.name|dishes=\{filteredMenuDishes\}/,
  );
  assert.match(stallDetail, /onPress=\{\(\) => onPress\(dish\)\}/);
  assert.match(stallDetail, /<NoDishPhoto dishName=\{dish\.name\}/);
  assert.match(stallDetail, /<StallMenuDishCard/);
  assert.match(
    stallDetail,
    /navigation\.navigate\("DishDetail", \{\s*dishId: activeDish\.id,\s*source: "stall_menu"/,
  );
});
