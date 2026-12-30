import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

test("Stitch Search quick filters use supported result filters", () => {
  const home = read("src/app/screens/search/DishSearchScreen.tsx");
  const filters = read("src/features/search/browseFilters.ts");
  // SEARCH-X5: the tab is "Home" now, so the back button does not name a tab.
  assert.match(home, /accessibilityLabel="Go back"/);
  // SEARCH-11: the text is matched by name only, so no hint promises "halal under $8".
  assert.doesNotMatch(home, /halal under \$8/i);
  assert.match(home, /placeholder="Try laksa or chicken rice"/);
  assert.match(home, /navigation\.canGoBack\(\)[\s\S]*navigation\.goBack\(\)/);
  assert.match(home, /navigation\.navigate\("MainTabs", \{ screen: "Discover" \}\)/);
  assert.match(home, /if \(isAuthenticated\)[\s\S]*screen: "TasteQuiz",[\s\S]*mode: "profile"/);
  assert.match(home, /label="Near me"[\s\S]{0,240}quickFilter\(undefined\)/);
  assert.match(
    home,
    /label=\{quickBudget\.label\}[\s\S]{0,240}quickFilter\(quickBudget\.filterId\)/,
  );
  assert.match(home, /label="Halal"[\s\S]{0,240}quickFilter\("Halal"\)/);
  // Owner decision (round 2): no Rice chip.
  assert.doesNotMatch(home, /label[:=] ?"Rice"/);
  assert.doesNotMatch(home, /quickFilter\("Open Now"\)/);
  assert.match(filters, /export const BROWSE_FILTER_IDS = \[/);
  assert.match(home, /initialFilter: filter/);
});

test("Stitch Search featured cards show catalog dishes and open the corresponding detail", () => {
  const home = read("src/app/screens/search/DishSearchScreen.tsx");
  assert.match(home, /\.listDishes\(\{ limit: 3, sort: "quality" \}\)/);
  assert.match(home, /featuredDishes\.map\(\(dish, position\) => \(/);
  assert.match(
    home,
    /navigation\.navigate\("DishDetail", \{\s*dishId: dish\.id,\s*source: "search_featured",\s*prefill: dishPrefillFrom\(dish\),\s*\}\)/,
  );
  assert.match(home, /imageUrl=\{dish\.imageUrl\}/);
  assert.match(home, /dish\.price != null/);
  assert.match(home, /Recent searches/);
  assert.match(home, /Hawker classics/);
});
