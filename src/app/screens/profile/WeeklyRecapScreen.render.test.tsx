import assert from "node:assert/strict";
import test from "node:test";
import { Dimensions } from "react-native";

import { WeeklyRecapScreen } from "@/app/screens/profile/WeeklyRecapScreen";
import { singaporeWeekIndex } from "@/features/passport/weeklyStreak";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

test("the recap puts visited stalls and dishes together and shows the actual stamp and photos", async () => {
  await enterScenario("user");
  const { passport, discovery, reviews } = getHungryService();
  const repository = getDataRepository();
  const originalEvents = passport.getPassportProgressEvents;
  const originalStamps = passport.getPassportStamps;
  const originalDetails = discovery.getItemDetails;
  const originalReviews = reviews.getUserReviews;
  const originalInteractions = repository.listStallInteractions;
  const originalDimensions = Dimensions.get;
  Dimensions.get = (dimension) => ({ ...originalDimensions(dimension), width: 320, fontScale: 1 });
  const date = "2026-11-28T12:00:00Z";
  const week = singaporeWeekIndex(Date.parse(date));
  const metadata = { userId: "user", categoryId: "cuisine-hawker", createdAt: date };
  let lookup: Parameters<typeof originalDetails>[0] | undefined;
  passport.getPassportProgressEvents = async () => [
    { ...metadata, id: "visit", eventType: "stall_visited", referenceId: "recap-stall" },
    { ...metadata, id: "ate", eventType: "dish_tried", referenceId: "recap-dish" },
    { ...metadata, id: "ate-no-photo", eventType: "dish_tried", referenceId: "recap-no-photo" },
  ];
  passport.getPassportStamps = async () => [
    {
      ...metadata,
      id: "recap-stamp",
      level: 2,
      dishesTriedCount: 0,
      stallsVisitedCount: 3,
      stallsSubmittedCount: 0,
      reviewsPostedCount: 0,
      photosPostedCount: 0,
      portfolioItemsAdded: 0,
      publicPortfoliosPublished: 0,
      trailsCompleted: 0,
      updatedAt: date,
    },
  ];
  reviews.getUserReviews = async () => [];
  repository.listStallInteractions = async () => [];
  discovery.getItemDetails = async (params) => {
    lookup = params;
    return [
      {
        dishId: "recap-dish",
        stallId: "recap-stall",
        name: "Jalapeño fritters",
        stallName: "The Test Stall",
        imageUrl: "https://example.com/recap-dish.jpg",
      },
      { dishId: "recap-no-photo", name: "Nasi lemak" },
      {
        stallId: "recap-stall",
        name: "The Test Stall",
        imageUrl: "https://example.com/recap-stall.jpg",
      },
    ];
  };

  try {
    const view = await renderScreen(WeeklyRecapScreen as never, {
      name: "WeeklyRecap",
      params: { week },
    });
    const stalls = view.findByTestId("recap-stalls");
    const dishes = view.findByTestId("recap-dishes");
    const achievements = view.findByTestId("recap-achievements");
    assert.ok(stalls && dishes && achievements);
    assert.equal(getComputedStyle(view.findByTestId("recap-sections")!).flexDirection, "row");
    assert.equal(stalls.parentElement, dishes.parentElement);
    assert.notEqual(stalls.parentElement, achievements.parentElement);
    assert.equal(stalls.parentElement?.parentElement, achievements.parentElement?.parentElement);
    assert.ok(view.findByText("Jalapeño fritters"));
    assert.ok(view.findByText("The Test Stall"));
    assert.ok(view.findByText("Nasi lemak"));
    assert.ok(view.findByText("Hawker Food Explorer: Return visit"));
    assert.ok(view.findByTestId("recap-photo-dish-recap-dish"));
    assert.ok(view.findByTestId("recap-photo-stall-recap-stall"));
    assert.equal(view.findByTestId("recap-photo-dish-recap-no-photo"), null);
    assert.deepEqual(lookup, {
      dishIds: ["recap-dish", "recap-no-photo"],
      stallIds: ["recap-stall"],
    });
  } finally {
    await cleanup();
    passport.getPassportProgressEvents = originalEvents;
    passport.getPassportStamps = originalStamps;
    discovery.getItemDetails = originalDetails;
    reviews.getUserReviews = originalReviews;
    repository.listStallInteractions = originalInteractions;
    Dimensions.get = originalDimensions;
  }
});

test("the recap stacks its sections at accessibility text size", async () => {
  await enterScenario("user");
  const originalDimensions = Dimensions.get;
  Dimensions.get = (dimension) => ({ ...originalDimensions(dimension), width: 320, fontScale: 2 });
  try {
    const view = await renderScreen(WeeklyRecapScreen as never, {
      name: "WeeklyRecap",
      params: { week: singaporeWeekIndex(Date.parse("2026-11-28T12:00:00Z")) },
    });
    const contents = view.findByTestId("recap-sections");
    assert.ok(contents);
    assert.equal(getComputedStyle(contents).flexDirection, "column");
    assert.ok(view.findByText("Where you went"));
    assert.ok(view.findByText("What you ate"));
    assert.ok(view.findByText("Achievements unlocked"));
  } finally {
    await cleanup();
    Dimensions.get = originalDimensions;
  }
});
