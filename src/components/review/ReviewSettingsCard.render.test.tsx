// The settings of a review (who can see it, the Food Portfolio, optional detail) on their own, then
// the whole editor posting the entry.
// Run with `node scripts/test-render.mjs src/components/review/ReviewSettingsCard.render.test.tsx`.

import assert from "node:assert/strict";
import { act, createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { PostComposerScreen } from "@/app/screens/post/PostComposerScreen";
import { ReviewScreen } from "@/app/screens/review/ReviewScreen";
import { ReviewSettingsCard } from "@/components/review/ReviewSettingsCard";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { notifyChoiceSheetClosed, useChoiceSheetStore } from "@/store/useChoiceSheetStore";
import { useReviewDraftStore } from "@/store/useReviewDraftStore";
import { useUIStore } from "@/store/useUIStore";
import type { SubmitReviewInput } from "@/lib/services/types";
import { cleanup, render, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
const savedFlags = { ...flags };
const restores: (() => void)[] = [];

function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

beforeEach(async () => {
  await enterScenario("user");
  flags.foodPortfolioEnabled = true;
});
afterEach(async () => {
  await cleanup();
  Object.assign(flags, savedFlags);
  useReviewDraftStore.getState().resetDraft();
  useUIStore.getState().hideReviewSuccess();
  while (restores.length) restores.pop()!();
});

/** Picks from the "Who can see it" sheet, as its host does. */
async function chooseVisibility(view: RenderResult, choice: "public" | "private") {
  const row = view.findByLabel(/^Who can see it: /);
  await view.press(row);
  await act(async () => {
    useChoiceSheetStore.getState().settle(choice);
    notifyChoiceSheetClosed();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 120)));
}

type CardProps = Parameters<typeof ReviewSettingsCard>[0];

function card(overrides: Partial<CardProps> = {}, portfolio: Partial<CardProps["portfolio"]> = {}) {
  return createElement(ReviewSettingsCard, {
    portfolio: {
      enabled: false,
      onToggle: () => undefined,
      visibility: "public",
      onVisibilityChange: () => undefined,
      ...portfolio,
    },
    detailOpen: false,
    onToggleDetail: () => undefined,
    detailCount: 0,
    children: null,
    ...overrides,
  } as CardProps);
}

test("three rows: who can see it, the Food Portfolio switch and the optional detail", async () => {
  const calls: unknown[] = [];
  const view = await render(
    card(
      { onToggleDetail: () => calls.push("detail") },
      {
        onToggle: (on: boolean) => calls.push(on),
        onVisibilityChange: (value: string) => calls.push(value),
      },
    ),
  );
  assert.match(view.text(), /Who can see it.*Everyone.*Add to my Food Portfolio.*More detail/);
  await view.press(view.findByLabel("Add to my Food Portfolio"));
  await view.press(view.findByLabel("More detail, optional"));
  assert.deepEqual(calls, [true, "detail"]);
  // An Only me review lives in the Food Portfolio, so choosing it switches that on too.
  await chooseVisibility(view, "private");
  assert.deepEqual(calls, [true, "detail", "private", true]);
});

test("Only me says who sees it, and its switch cannot make the review public", async () => {
  const view = await render(card({}, { enabled: true, visibility: "private" }));
  assert.ok(view.findByLabel("Who can see it: Only me"));
  assert.match(view.text(), /It earns no points and gets no medal/);
  assert.equal(view.findByLabel("Add to my Food Portfolio")?.getAttribute("aria-disabled"), "true");
});

test("without the Food Portfolio only the optional detail is left, with its answers counted", async () => {
  const view = await render(card({ portfolio: undefined, detailCount: 2 }));
  assert.ok(!view.findByText("Who can see it"));
  assert.ok(!view.findByText("Add to my Food Portfolio"));
  assert.match(view.text(), /More detail2 answered/);
});

/** A catalog dish with a dish type (set for the test when the mock catalog has none). */
function typedDish() {
  const repository = getDataRepository();
  const dishes = repository
    .listBuildings()
    .flatMap((building) => repository.listVenuesByBuilding(building.id))
    .flatMap((venue) => repository.listDishesByVenue(venue.id));
  const dish = dishes.find((item) => item.foodTypeTag) ?? dishes[0];
  const stored = repository.getDishById(dish.id) ?? dish;
  if (!stored.foodTypeTag) {
    stored.foodTypeTag = "laksa";
    restores.push(() => {
      stored.foodTypeTag = undefined;
    });
  }
  return stored;
}

test("the editor shows words, photos and who can see it at once, with the photo optional", async () => {
  const dish = typedDish();
  const draft = useReviewDraftStore.getState();
  draft.selectDish(dish.venueId, dish.id);
  draft.setRating(4);
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  assert.match(view.text(), /Your review.*Photos.*Who can see it.*Everyone/);
  assert.ok(view.findByTestId("review-settings"));
  // A photo stays optional (sh, 2026-11-04), and the dish still reaches the portfolio.
  assert.equal(
    view.findByText("Post")?.closest("[role=button], button")?.getAttribute("aria-disabled") ===
      "true",
    false,
  );
  assert.doesNotMatch(view.text(), /Rate all six tastes/, "tastes are optional");
});

test("posting sends the entry with its visibility in one call, and offers its medal after", async () => {
  const dish = typedDish();
  const draft = useReviewDraftStore.getState();
  draft.selectDish(dish.venueId, dish.id);
  draft.setRating(5);
  draft.addPhoto("file:///dish.jpg");
  const submitted: SubmitReviewInput[] = [];
  stub(getHungryService().reviews, "submitReview", async (input) => {
    submitted.push(input);
    return { portfolioPostId: "new-post" };
  });
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  await view.press(view.findByText("Post"));
  await view.settle();
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].dishId, dish.id);
  assert.equal(submitted[0].portfolio?.visibility, "public");
  const posted = useUIStore.getState().reviewSuccess;
  assert.equal(posted?.portfolioPostId, "new-post");
  assert.equal(posted?.foodType, dish.foodTypeTag);
});

test("an Only me entry is sent private and is offered no medal", async () => {
  const dish = typedDish();
  const draft = useReviewDraftStore.getState();
  draft.selectDish(dish.venueId, dish.id);
  draft.setRating(5);
  draft.addPhoto("file:///dish.jpg");
  const submitted: SubmitReviewInput[] = [];
  stub(getHungryService().reviews, "submitReview", async (input) => {
    submitted.push(input);
    return { portfolioPostId: "new-post" };
  });
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  await chooseVisibility(view, "private");
  await view.press(view.findByText("Post"));
  await view.settle();
  assert.equal(submitted[0].portfolio?.visibility, "private");
  assert.ok(!useUIStore.getState().reviewSuccess?.portfolioPostId);
});

test("a saved draft reopens with Only me still chosen, and a new review starts public", async () => {
  const dish = typedDish();
  const draft = useReviewDraftStore.getState();
  draft.selectDish(dish.venueId, dish.id);
  draft.setRating(4);
  const submitted: SubmitReviewInput[] = [];
  stub(getHungryService().reviews, "submitReview", async (input) => {
    submitted.push(input);
    return { portfolioPostId: "new-post" };
  });
  const first = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await first.settle();
  await chooseVisibility(first, "private");
  await cleanup();

  const reopened = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await reopened.settle();
  await reopened.press(reopened.findByText("Post"));
  await reopened.settle();
  assert.equal(submitted[0].portfolio?.visibility, "private");
  assert.equal(useReviewDraftStore.getState().entryVisibility, "public", "the next review");
});

test("a dish without a photo still goes to the portfolio, public or Only me", async () => {
  for (const visibility of ["public", "private"] as const) {
    const dish = typedDish();
    const draft = useReviewDraftStore.getState();
    draft.resetDraft();
    draft.selectDish(dish.venueId, dish.id);
    draft.setRating(4);
    const submitted: SubmitReviewInput[] = [];
    stub(getHungryService().reviews, "submitReview", async (input) => {
      submitted.push(input);
      return { portfolioPostId: "new-post" };
    });
    const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
    await view.settle();
    if (visibility === "private") await chooseVisibility(view, "private");
    await view.press(view.findByText("Post"));
    await view.settle();
    assert.equal(submitted.length, 1);
    assert.equal(submitted[0].portfolio?.visibility, visibility);
    assert.deepEqual(submitted[0].photos, []);
    await cleanup();
  }
});

test("a failed review with its entry keeps the draft and says nothing was posted", async () => {
  const dish = typedDish();
  const draft = useReviewDraftStore.getState();
  draft.selectDish(dish.venueId, dish.id);
  draft.setRating(5);
  draft.addPhoto("file:///dish.jpg");
  stub(getHungryService().reviews, "submitReview", async () => {
    throw Object.assign(new Error("We could not check your photo yet. Try again."), {
      code: "23514",
    });
  });
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  await view.press(view.findByText("Post"));
  await view.settle();
  assert.equal(
    useUIStore.getState().toast?.message,
    "We could not check your photo yet. Try again.",
  );
  assert.equal(
    useReviewDraftStore.getState().draft.photos.length,
    1,
    "the draft is kept for a retry",
  );
});

test("the Post route hands its dish and stall to the one Add a dish composer", async () => {
  const view = await renderScreen(PostComposerScreen as never, {
    name: "Post",
    params: { dishId: "dish-1", venueId: "venue-1" },
  });
  await view.settle();
  const replaced = view.navigation.calls.filter((call) => call.method === "replace").at(-1);
  assert.deepEqual(replaced?.args, [
    "ReviewStack",
    { screen: "ReviewMain", params: { dishId: "dish-1", venueId: "venue-1" } },
  ]);
});

test("useReviewDraftStore.setCoverPhoto promotes any selected photo to portfolio cover (index 0)", () => {
  const store = useReviewDraftStore.getState();
  store.addPhoto("file:///first.jpg");
  store.addPhoto("file:///second.jpg");
  store.addPhoto("file:///third.jpg");
  store.setCoverPhoto("file:///third.jpg");
  assert.deepEqual(useReviewDraftStore.getState().draft.photos, [
    "file:///third.jpg",
    "file:///first.jpg",
    "file:///second.jpg",
  ]);
});
