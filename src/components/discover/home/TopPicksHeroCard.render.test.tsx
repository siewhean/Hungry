import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { searchResultToDiscoverBite } from "@/features/discover/bites";
import { dishes } from "@/lib/services/mock/data";
import { cleanup, render } from "@/test/render";

import { TopPicksHeroCard } from "./TopPicksHeroCard";

afterEach(cleanup);

const picks = dishes
  .slice(0, 3)
  .map((dish, index) => searchResultToDiscoverBite({ dish, score: 3 - index }, index));
const dishById = new Map(dishes.map((dish) => [dish.id, dish]));

test("equal rows keep the eligible order and tap targets, including a missing photo", async () => {
  const first = { ...picks[0]!, photoUrl: "", distanceMeters: 321.25 };
  const bites = [first, ...picks.slice(1)];
  const opened: string[] = [];
  const refreshed: string[] = [];
  const view = await render(
    <TopPicksHeroCard
      mealLabel="Lunch"
      bites={bites}
      dishById={new Map()}
      onOpenBite={(bite) => opened.push(bite.dishId)}
      onRefreshPicks={(ids) => refreshed.push(...ids)}
    />,
  );
  assert.ok(view.findByText("Your top 3 for lunch"));
  assert.ok(view.findByText("Within 1 km"));
  assert.ok(view.findByText("Within 322 m"));
  assert.doesNotMatch(view.text(), /% match|Popular local pick|Swipe more/);
  for (const [index, bite] of bites.entries()) {
    const row = view.findByLabel(new RegExp(`^Pick ${index + 1} of 3,`))!;
    assert.ok(row.textContent?.includes(bite.dishName));
    assert.ok(row.textContent?.includes(bite.venueName));
    await view.press(row);
  }
  await view.press(view.findByLabel("Refresh meal picks within 1 km"));
  assert.deepEqual(
    opened,
    bites.map((bite) => bite.dishId),
  );
  assert.deepEqual(refreshed, opened);
});

test("late-night choices never pad sparse results, invent a price or request an unavailable refresh", async () => {
  const one = { ...picks[0]!, price: 0, distanceMeters: 1000 };
  const view = await render(
    <TopPicksHeroCard
      mealLabel="Late-night meals"
      bites={[one]}
      dishById={new Map()}
      onOpenBite={() => {}}
    />,
  );
  assert.ok(view.findByText("Your pick for late-night meals"));
  assert.ok(view.findByText("Price not listed"));
  assert.ok(view.findByLabel(/^Pick 1 of 1,.*Within 1000 m/));
  assert.equal(view.findByTestId("top-picks-refresh"), null);
  await view.rerender(
    <TopPicksHeroCard
      mealLabel="Breakfast"
      bites={picks.slice(0, 2)}
      dishById={dishById}
      onOpenBite={() => {}}
    />,
  );
  assert.ok(view.findByText("Your top 2 for breakfast"));
  assert.equal(view.findByLabel(/^Pick 3/), null);
  await view.rerender(
    <TopPicksHeroCard mealLabel="Dinner" bites={[]} dishById={dishById} onOpenBite={() => {}} />,
  );
  assert.equal(view.findByTestId("home-top-picks-hero"), null);
});

test("display suffix cleanup and VoiceOver preserve the source dish identity", async () => {
  const original = picks[0]!;
  const bite = { ...original, dishName: `${original.dishName} (DM4_05)` };
  const view = await render(
    <TopPicksHeroCard
      mealLabel="Dinner"
      bites={[bite]}
      dishById={dishById}
      onOpenBite={(selected) => assert.equal(selected, bite)}
    />,
  );
  const row = view.findByTestId(`top-picks-dish-${bite.dishId}`)!;
  assert.ok(row.textContent?.includes(original.dishName));
  assert.doesNotMatch(view.text(), /DM4_05/);
  assert.doesNotMatch(row.getAttribute("aria-label") ?? "", /DM4_05/);
  await view.press(row);
});

test("C1 Option A renders lead #1 with save heart, 2 compact rows with chevrons, Open only when verified, and dietary context", async () => {
  const toggled: string[] = [];
  const openMap = new Map<string, "open" | "unknown" | "closed">([
    [picks[0]!.venueId, "open"],
    [picks[1]!.venueId, "unknown"],
  ]);
  const view = await render(
    <TopPicksHeroCard
      mealLabel="Lunch"
      bites={picks}
      dishById={dishById}
      savedDishIds={new Set([picks[0]!.dishId])}
      openStatusByVenueId={openMap}
      activeDietaryLabels={["halal"]}
      onToggleSave={(bite) => toggled.push(bite.dishId)}
      onOpenBite={() => {}}
      onRefreshPicks={() => {}}
    />,
  );
  assert.ok(view.findByText(/Filtered: halal/));
  assert.ok(
    view.findByTestId(`top-picks-open-${picks[0]!.dishId}`),
    "verified open badge shown on lead",
  );
  assert.doesNotMatch(
    view.findByTestId(`top-picks-dish-${picks[1]!.dishId}`)!.getAttribute("aria-label") ?? "",
    /\bOpen\b/,
    "unknown hours never show Open",
  );
  assert.ok(
    view.findByTestId(`top-picks-chevron-${picks[1]!.dishId}`),
    "compact row #2 has chevron",
  );
  assert.ok(
    view.findByTestId(`top-picks-chevron-${picks[2]!.dishId}`),
    "compact row #3 has chevron",
  );
  const saveBtn = view.findByTestId(`top-picks-save-${picks[0]!.dishId}`)!;
  assert.match(saveBtn.getAttribute("aria-label") ?? "", /^Remove .* from saved$/);
  await view.press(saveBtn);
  assert.deepEqual(toggled, [picks[0]!.dishId]);
});
