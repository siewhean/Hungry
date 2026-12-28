import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { readHomeSource, readRepoFile } from "@/test/sourceContracts";

test("Discover feed falls back to the radius search and ranks by computed distance", () => {
  const migration = readRepoFile(
    "supabase/migrations/20261019130000_discovery_feed_area_fallback_distance.sql",
  );
  const smoke = readRepoFile("supabase/smoke/discovery_feed_area_fallback_distance.sql");

  assert.match(migration, /security invoker/i);
  assert.match(migration, /where not \(params\.area_requested and params\.area_found\)/);
  assert.doesNotMatch(migration, /top_dish\.distance_meters/);
  assert.doesNotMatch(migration, /priced_menu_venues/);
  assert.match(
    migration,
    /order by filtered\.has_menu desc, filtered\.request_distance_meters asc nulls last/,
  );
  assert.match(smoke, /Hungry Smoke Unknown Area/);
  assert.match(smoke, /^rollback;/m);
});

test("Discover follows the phone's location and offers to turn it on when it is off", () => {
  const screen = readHomeSource();

  // No OS permission prompt on mount; only the "Use current location" press asks.
  assert.doesNotMatch(screen, /useEffect\(\(\) => \{[^}]*grantLocation\(/);
  assert.match(screen, /const handleUseCurrentLocation = useCallback\(async \(\) => \{/);
  // Home follows a real fix. When there is no fix or manual pick, use the launch area.
  const readArgs = readRepoFile("src/features/discover/discoverReadArgs.ts");
  assert.match(screen, /getDiscoverReadArgs\(\{/);
  assert.match(
    readArgs,
    /const needsAreaChoice = effective\.isApproximate && !location\.manualLocation/,
  );
  assert.match(readArgs, /needsAreaChoice \? fallbackArea\.coordinate : effective\.coordinate/);
  assert.match(readArgs, /radiusMeters: DISCOVER_AREA_RADIUS_METERS/);
  assert.match(
    screen,
    /getNearestSingaporeArea\(discoverLocationLatitude, discoverLocationLongitude\)/,
  );
  assert.match(
    screen,
    /hasManualAreaPick \|\| needsDiscoverAreaChoice \? "Showing food in" : "You are at"/,
  );
  assert.match(
    screen,
    /\{hasManualAreaPick \? \([\s\S]*?accessibilityLabel="Use current location"[\s\S]*?\) : needsDiscoverAreaChoice && locationHydrated \? \(\s*<Chip\s*label="Turn on location"/,
  );
  // Round five: the place name in the header opens the area picker so the diner can browse another area.
  assert.match(screen, /Change location\./);
  assert.match(screen, /ManualLocationPicker/);
  assert.doesNotMatch(screen, /handleChangeArea/);
});

test("Decide for me picks and logs once, on the result screen, at the effective location", () => {
  const discover = readHomeSource();
  const result = readRepoFile("src/app/screens/discover/DecideForMeResultScreen.tsx");
  const handler =
    discover.match(/const handleDecideForMe = \(\) => \{[\s\S]*?\n {2}\};/)?.[0] ?? "";

  assert.ok(handler, "handleDecideForMe should exist");
  assert.doesNotMatch(handler, /getDecideForMe|searchDishes|recordTasteInteraction/);
  assert.match(handler, /setDecideForMe\(undefined\)/);
  // The app's own pick is an impression, never logged as a click (behaviour test:
  // discover/decide.render.test.tsx).
  assert.doesNotMatch(result, /buttonId: "decide_for_me"/);
  assert.match(result, /recordImpression\("decide", \[dish\.id\]\)/);
  // The default point is not where the diner is: no area is named from it.
  assert.match(
    result,
    /isLocationApproximate\s*\? undefined\s*: getNearestSingaporeAreaWithin\(locationLatitude, locationLongitude\)/,
  );
});

test("Discover rails no longer claim prep times or curation they do not have", () => {
  const screen = readHomeSource();

  assert.doesNotMatch(screen, /&lt; 15 MIN|★ CURATED|MUST ORDER|Editor&apos;s Choice/);
  assert.match(screen, /title=\{`Most reviewed \$\{trendingAreaPhrase\}`\}/);
  assert.match(screen, /Top rated/);
});

test("Top rated rail never falls back to trending dishes under its 4.4+ label", () => {
  const screen = readHomeSource();
  const editorChoice =
    screen.match(/const unfilteredEditorChoiceCards = useMemo\([\s\S]*?\n {2}\);/)?.[0] ?? "";

  assert.ok(editorChoice, "unfilteredEditorChoiceCards should exist");
  assert.doesNotMatch(editorChoice, /trending/);
  // A dish with no reviews shows no rating instead of "0.0".
  assert.match(screen, /const hasRating = bite\.cravingCount > 0 && bite\.rating > 0;/);
});

test("Crave swipes act on the current card and record taste signals", () => {
  const crave = readRepoFile("src/app/screens/discover/CraveScreen.tsx");

  assert.match(crave, /swipeHandlersRef\.current\.swipeRight\(\)/);
  assert.match(crave, /swipeHandlersRef\.current = \{ swipeRight, swipeLeft \}/);
  assert.match(crave, /profile\.favouriteDishIds\.includes\(currentDish\.id\)/);
  assert.match(crave, /buttonId: "crave_swipe_left"/);
});

test("Home map centres on the user, wires catalog pins and keeps Mapbox attribution", () => {
  const map = readRepoFile("src/app/screens/discover/HomeMapScreen.tsx");
  const surface = readRepoFile("src/components/map/MapSurface.tsx");

  assert.match(map, /centerCoordinate=\{mapCenter\}/);
  assert.match(map, /currentLocation=\{isLocationApproximate \? undefined : currentLocation\}/);
  assert.match(map, /onMarkerPress=\{handleRawMarkerPress\}/);
  assert.match(map, /displayMode === "list"\s*\?\s*\[MINIMIZED_HEIGHT, LIST_HEIGHT, FULL_HEIGHT\]/);
  assert.match(map, /"Recenter map on your location"/);
  assert.doesNotMatch(map, /Recenter map to default building/);
  assert.doesNotMatch(surface, /attributionEnabled=\{false\}|logoEnabled=\{false\}/);
  assert.match(surface, /__DEV__\s*\?\s*"Set `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN`/);
});

test("Screens with analytics mount effects are never preloaded", () => {
  const prefetch = readRepoFile("src/features/navigation/prefetch.ts");
  const discover = readHomeSource();

  assert.match(
    prefetch,
    /NON_PRELOADABLE_ROUTES[\s\S]*"DecideForMeResult"[\s\S]*"MapZoomedIn"[\s\S]*"QuickBites"[\s\S]*"SearchResults"/,
  );
  assert.match(prefetch, /if \(NON_PRELOADABLE_ROUTES\.has\(routeName\)\) \{\s*return;/);
  assert.doesNotMatch(
    discover,
    /preloadRoute\(navigation, "(DecideForMeResult|MapZoomedIn|QuickBites|SearchResults)"/,
  );
});

test("Collections are folded into Lists: no Collection screens, store or routes remain", () => {
  for (const removed of [
    "src/app/screens/discover/CollectionListScreen.tsx",
    "src/app/screens/discover/CollectionDetailScreen.tsx",
    "src/components/collections/CollectionCard.tsx",
    "src/store/useCollectionStore.ts",
  ]) {
    assert.equal(existsSync(path.join(process.cwd(), removed)), false, removed);
  }
  const rootNavigator = readRepoFile("src/app/navigation/RootNavigator.tsx");
  const navigationTypes = readRepoFile("src/app/navigation/navigationTypes.ts");
  const repositoryTypes = readRepoFile("src/lib/services/types.ts");
  assert.doesNotMatch(rootNavigator, /Collection(List|Detail)/);
  assert.doesNotMatch(navigationTypes, /Collection(List|Detail)/);
  assert.doesNotMatch(repositoryTypes, /listCollections|FoodCollection/);

  // The stall "Add to List" action saves into the user's Lists (portfolio) flow.
  const bar = readRepoFile("src/components/stall/StallInteractionBar.tsx");
  const stallDetail = readRepoFile("src/app/screens/detail/StallDetailScreen.tsx");
  assert.match(bar, /onAddToList\?: \(\) => void;/);
  assert.doesNotMatch(bar, /onAddToCollection/);
  assert.match(
    stallDetail,
    /onAddToList=\{\s*showDeferredDetailControls && FEATURE_FLAGS\.portfoliosEnabled\s*\? \(\) => void detailSaveActions\.addToPortfolio\(\)/,
  );
});

test("Search hides empty sections and controls the backend ignores", () => {
  const home = readRepoFile("src/app/screens/search/DishSearchScreen.tsx");
  const results = readRepoFile("src/app/screens/search/SearchResultsScreen.tsx");
  const repository = readRepoFile("src/lib/services/supabase/supabaseRepository.ts");

  assert.doesNotMatch(home, /within 2km/);
  // The paged catalog has no local suggestions or taste sliders, and maps only
  // noodles/rice into a cuisine filter, so the landing offers just those chips.
  assert.doesNotMatch(home, /suggestedDish|collections|TasteFilter|getSearchResultsAsync/);
  assert.match(home, /const CATALOG_CATEGORIES: SearchCategory\[\] = \["noodles", "rice"\]/);
  const browseGrid = readRepoFile("src/features/search/browseGrid.ts");
  assert.match(
    browseGrid,
    /radiusMeters: query \|\| input\.buildingId \? undefined : BROWSE_RADIUS_METERS/,
  );
  assert.match(browseGrid, /BROWSE_RADIUS_METERS = 3_000/);
  assert.doesNotMatch(results, /rawCatalogRequest/);
  // Only location browsing is radius-bound, and never with a radius past Postgres int range.
  assert.match(
    repository,
    /p_radius_meters:\s*hasLocation && !query && filters\.radius > 0 && filters\.radius <= 2_147_483_647\s*\? Math\.round\(filters\.radius\)\s*: null/,
  );
});

test("Search browse: guests can browse, chips never show everything, errors stay friendly", () => {
  const results = readRepoFile("src/app/screens/search/SearchResultsScreen.tsx");

  // The catalog is guest-readable, so there is no sign-in wall on browse.
  assert.doesNotMatch(results, /Sign in to browse the full directory/);
  assert.match(
    readRepoFile("src/features/search/browseGrid.ts"),
    /const flag = DIETARY_FILTER_FLAGS\[id\];\s*if \(flag\) dietaryFlags\.add\(flag\)/,
  );
  assert.doesNotMatch(results, /body=\{error\}/);
  assert.match(results, /errorMessage=\{error\}/);
  assert.match(results, /reportError\(loadError/);
});

test("Area picker returns already-onboarded users without re-completing onboarding", () => {
  const picker = readRepoFile("src/app/screens/onboarding/ManualLocationPickerScreen.tsx");
  const submit =
    picker.match(/const finish = \(message: string\) => \{[\s\S]*?\n {2}\};/)?.[0] ?? "";

  assert.ok(submit, "finish should exist");
  assert.match(
    submit,
    /if \(!isOnboarding\) \{[\s\S]*?navigation\.goBack\(\);\s*return;\s*\}[\s\S]*?navigation\.navigate\(nextOnboardingRoute\("ManualLocationPicker"\)\)/,
  );
  assert.match(
    picker,
    /const isOnboarding =\s+route\.params\?\.mode === "onboarding" \|\| \(!isSettingsMode && !hasCompletedOnboarding\);/,
  );
  assert.doesNotMatch(picker, /completeOnboarding/);
});

test("Home map preserves manual pans when the effective coordinates refresh", () => {
  const map = readRepoFile("src/app/screens/discover/HomeMapScreen.tsx");

  assert.match(map, /centeredBuildingNameRef\.current === selectedBuilding\?\.name\) return;/);
  assert.match(
    map,
    /centeredBuildingNameRef\.current = selectedBuilding\?\.name;\s*setMapCenter\(activeBuildingCoordinate\)/,
  );
});

test("Live Home Map reads native idle bounds and invalidates requests as the camera moves", () => {
  const map = readRepoFile("src/app/screens/discover/HomeMapScreen.tsx");
  const surface = readRepoFile("src/components/map/MapSurface.tsx");

  assert.match(surface, /onMapIdle=\{[\s\S]+?bounds\.ne[\s\S]+?bounds\.sw/);
  assert.match(map, /if \(hasLiveMapSurface\(\) && !nativeBounds\) return;/);
  assert.match(map, /getMapViewport\(\{\s*\.\.\.bounds,/);
  assert.match(map, /onViewportMoving=\{\(\) => setNativeBounds\(undefined\)\}/);
  assert.match(map, /if \(!active\) return;\s*(?:if \(query|setRawMapItems)/);
  assert.match(map, /Jurong West Hawker Centre/);
});

test("Map is open to every diner from the List/Map toggle on Home, guests included", () => {
  const discover = readHomeSource();
  const map = readRepoFile("src/app/screens/discover/HomeMapScreen.tsx");
  const toggle = readRepoFile("src/components/ui/SegmentedControl.tsx");
  const navigator = readRepoFile("src/app/navigation/RootNavigator.tsx");

  // No merchant/dev-only gate on the Discover map entry.
  assert.match(
    discover,
    /<SavedViewSwitch[\s\S]*?value="list"[\s\S]*?onChange=\{\(\) => navigation\.navigate\("DiscoverMap"\)\}/,
  );
  assert.doesNotMatch(
    discover,
    /\{isUserMode \? null : \(\s*<View style=\{\{ marginTop: -spacing\[0\.5\] \}\}>/,
  );
  assert.match(map, /accessibilityLabel="Go back"\s+onPress=\{backToList\}/);
  // Back always returns to the Discover tab, even when the stack below the map is Home.
  const backToList =
    map.match(/const backToList = useCallback\([\s\S]*?\}, \[navigation\]\);/)?.[0] ?? "";
  assert.match(backToList, /navigation\.popTo\("MainTabs", \{ screen: "Discover" \}\)/);
  assert.doesNotMatch(backToList, /goBack\(\)/);
  assert.match(toggle, /accessibilityRole="radio"/);
  assert.match(toggle, /accessibilityState=\{\{ checked: selected \}\}/);

  // DiscoverMap is not an auth-required route; guests see the map and its pins.
  const protectedRoutes = navigator.match(/const PROTECTED_ROOT_ROUTES[\s\S]*?\]\);/)?.[0] ?? "";
  assert.ok(protectedRoutes, "PROTECTED_ROOT_ROUTES should exist");
  assert.doesNotMatch(protectedRoutes, /"DiscoverMap"/);
  assert.doesNotMatch(map, /if \(!isAuthenticated\)/);
  assert.doesNotMatch(map, /GuestMapPrompt/);
});
