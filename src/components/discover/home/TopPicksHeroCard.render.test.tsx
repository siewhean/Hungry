import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { act } from "react";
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
  assert.ok(!view.findByTestId("top-picks-lead-photo"));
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
  const saveBtn2 = view.findByTestId(`top-picks-save-${picks[1]!.dishId}`)!;
  const saveBtn3 = view.findByTestId(`top-picks-save-${picks[2]!.dishId}`)!;
  assert.match(saveBtn2.getAttribute("aria-label") ?? "", /^Save /);
  assert.match(saveBtn3.getAttribute("aria-label") ?? "", /^Save /);
  await view.press(saveBtn2);
  await view.press(saveBtn3);
  assert.deepEqual(
    toggled,
    picks.map((bite) => bite.dishId),
  );
});

test("truncated image paths are omitted, unexpected network errors preserve the lead frame", async () => {
  for (const suffix of ["(2", "(2).jpg"]) {
    const first = {
      ...picks[0]!,
      imageSourceType: "dish" as const,
      photoUrl: "https://example.org/product%20" + suffix,
    };
    const view = await render(
      <TopPicksHeroCard
        mealLabel="Dinner"
        bites={[first]}
        dishById={new Map()}
        onOpenBite={() => {}}
      />,
    );
    const frame = view.findByTestId("top-picks-lead-photo");
    if (suffix === "(2") assert.ok(!frame);
    else {
      const image = frame?.querySelector<HTMLElement & { __triggerError?: () => void }>(
        "[data-uri]",
      );
      assert.ok(image?.__triggerError);
      await act(async () => {
        image.__triggerError?.();
      });
      assert.equal(view.findByTestId("top-picks-lead-photo"), frame);
      assert.ok(!frame?.querySelector("[data-uri]"));
    }
    assert.ok(view.findByTestId(`top-picks-dish-${first.dishId}`));
    await cleanup();
  }
});

test("Top 3 keeps the same ranked dish and frame when its first photo fails", async () => {
  const dish = dishes[0]!;
  const primary = "https://example.org/main.jpg";
  const backup = "https://example.org/backup.jpg";
  const view = await render(
    <TopPicksHeroCard
      mealLabel="Dinner"
      bites={[
        { ...picks[0]!, photoUrl: primary, imageSourceType: "dish" },
        { ...picks[1]!, photoUrl: "https://example.org/venue.jpg", imageSourceType: "venue" },
        {
          ...picks[2]!,
          photoUrl: "https://media.usehungry.com/catalog/dish-assets/test.jpg",
          imageSourceType: "dish",
        },
      ]}
      dishById={new Map([[dish.id, { ...dish, imageUrl: primary, gallery: [primary, backup] }]])}
      onOpenBite={() => {}}
    />,
  );
  const frame = view.findByTestId("top-picks-lead-photo");
  const image = frame?.querySelector<HTMLElement & { __triggerError?: () => void }>("[data-uri]");
  assert.equal(image?.getAttribute("data-uri"), primary);
  await act(async () => {
    image?.__triggerError?.();
  });
  assert.equal(view.findByTestId("top-picks-lead-photo"), frame);
  assert.equal(frame?.querySelector("[data-uri]")?.getAttribute("data-uri"), backup);
  assert.ok(view.findByText("#2"));
  assert.ok(!view.findByTestId("top-picks-photo-2")?.querySelector("[data-uri]"));
  assert.ok(view.findByText("Illustration"));
  const art = view
    .findByTestId("top-picks-photo-3")
    ?.querySelector<HTMLElement & { __triggerError?: () => void }>("[data-uri]");
  assert.ok(art?.__triggerError);
  await act(async () => {
    art.__triggerError?.();
  });
  assert.ok(view.findByText("#3"));
  assert.doesNotMatch(view.text(), /Illustration/);
  assert.doesNotMatch(
    view.findByLabel(/^Pick 3 of 3,/)?.getAttribute("aria-label") ?? "",
    /illustration/i,
  );
});
