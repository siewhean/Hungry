import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { act } from "react";

import { StallSpotlightSection } from "@/components/discover/home/StallSpotlightSection";
import type { StallSpotlightItem } from "@/features/discover/stallSpotlight";
import { spacing } from "@/theme/tokens";
import { cleanup, render } from "@/test/render";
import type { DishDetail, TasteVector, VenueSummary } from "@/types/domain";

afterEach(cleanup);

const NEUTRAL: TasteVector = {
  sweet: 5,
  spicy: 5,
  sour: 5,
  salty: 5,
  rich: 5,
  aromatic: 5,
};

function makeItem(index: number): StallSpotlightItem {
  const venueId = `spot-${index}`;
  const venue: VenueSummary = {
    id: venueId,
    buildingId: "b-spot",
    name: `Spotlight Stall ${index}`,
    unitNumber: `#01-0${index}`,
    floor: "L1",
    isOpen: true,
    liveCrowd: "low",
    topDishId: `${venueId}-d1`,
    operatingHours: "10:00-22:00",
    deliveryLinks: [],
    buildingName: "Gek Poh Shopping Centre",
    distanceMeters: 180 + index * 30,
    cuisineTags: ["Hawker"],
    googleRating: 4.4,
    googleReviewCount: 120,
  };
  const makeDish = (d: number): DishDetail => ({
    id: `${venueId}-d${d}`,
    venueId,
    venueName: venue.name,
    buildingId: venue.buildingId,
    name: `Dish ${index}-${d}`,
    imageUrl: `https://cdn.example.com/${venueId}-d${d}.jpg`,
    price: 4.5 + d,
    priceRange: "$",
    rating: 4.6,
    reviewCount: 24,
    distanceMeters: venue.distanceMeters ?? 200,
    liveCrowd: "low",
    tasteTags: ["Rich"],
    tasteVector: NEUTRAL,
    dietaryFlags: [],
    mustOrder: d === 1,
    availabilityFlags: ["available"],
    gallery: [`https://cdn.example.com/${venueId}-d${d}.jpg`],
    reviews: [],
    unitNumber: venue.unitNumber,
    floor: venue.floor,
  });

  return {
    id: venueId,
    venue,
    heroImageUrl: makeDish(1).imageUrl ?? null,
    heroDish: makeDish(1),
    stripDishes: [makeDish(2), makeDish(3), makeDish(4), makeDish(5)],
    photoDishCount: 5,
    rating: 4.4,
    reviewCount: 120,
    locationLabel: `${venue.buildingName} ${venue.unitNumber} · ${venue.distanceMeters} m`,
    kickerLabel: "Hawker",
  };
}

test("StallSpotlightSection renders 5 cards with docked stall header at top and horizontal dish strip", async () => {
  const items = [1, 2, 3, 4, 5].map(makeItem);
  const openedDishes: string[] = [];
  const openedVenues: string[] = [];

  const view = await render(
    <StallSpotlightSection
      items={items}
      cardWidth={340}
      onOpenDish={(dish) => openedDishes.push(dish.id)}
      onOpenVenue={(item) => openedVenues.push(item.id)}
    />,
  );

  assert.match(view.text(), /Featured stalls/);
  assert.doesNotMatch(view.text(), /Top 5 photo menus/);

  for (const item of items) {
    assert.ok(view.findByTestId(`stall-spotlight-card-${item.id}`));
    assert.ok(view.findByTestId(`stall-spotlight-dishes-scroll-${item.id}`));
    assert.match(view.text(), new RegExp(item.venue.name));
    assert.match(view.text(), new RegExp(item.heroDish.name));
  }

  assert.doesNotMatch(view.text(), /Signature dish/);
  assert.ok(view.findByLabel(/View Spotlight Stall 1, .*#01-01.*4.4 out of 5, 120 reviews/));
  const card = view.findByTestId("stall-spotlight-card-spot-1")!;
  const width = parseFloat(card.style.width);
  const tile = view.findByTestId("stall-spotlight-dish-spot-1-d2")!;
  const tileWidth = parseFloat(tile.style.width);
  assert.equal(parseFloat(card.style.minHeight), Math.round(width * 1.23));
  assert.equal(card.style.height, "");
  const hero = view.findByTestId("stall-spotlight-hero-spot-1")!;
  const header = view.findByTestId("stall-spotlight-header-spot-1")!;
  const strip = view.findByTestId("stall-spotlight-dishes-scroll-spot-1")!;
  assert.ok(header.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(hero.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(parseFloat(hero.style.paddingTop), Math.round(width * 0.2));
  const fourthVisible = width - 2 - spacing[3] - 3 * (tileWidth + spacing[2]);
  assert.ok(fourthVisible >= spacing[4] && fourthVisible < tileWidth);
  assert.ok(view.findByTestId("stall-spotlight-dish-spot-1-d5"));

  await view.press(view.findByTestId("stall-spotlight-dish-spot-1-d2"));
  assert.deepEqual(openedDishes, ["spot-1-d2"]);

  await view.press(view.findByLabel(/View Spotlight Stall 1/));
  assert.deepEqual(openedVenues, ["spot-1"]);
  await view.press(view.findByTestId("stall-spotlight-hero-spot-2"));
  assert.deepEqual(openedVenues, ["spot-1", "spot-2"]);

  await view.unmount();
});

test("a venue cover identifies the stall and omits dish claims and unverified ratings", async () => {
  const item = makeItem(1);
  item.isVenueCover = true;
  item.heroImageUrl = "https://cdn.example.com/spot-1-hero.jpg";
  item.stripDishes.unshift(item.heroDish);
  item.reviewCount = 0;
  const view = await render(
    <StallSpotlightSection
      items={[item]}
      cardWidth={300}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  const hero = view.findByTestId("stall-spotlight-hero-spot-1")!;
  assert.equal(hero.getAttribute("aria-label"), "Open Spotlight Stall 1");
  assert.match(hero.textContent ?? "", /Spotlight Stall 1/);
  assert.doesNotMatch(hero.textContent ?? "", /Dish 1-1|5.50/);
  assert.doesNotMatch(view.text(), /4\.4|Top 1 photo menus/);
  assert.ok(view.findByTestId("stall-spotlight-dish-spot-1-d1"));
  await view.unmount();
});

test("Featured has no header or placeholder when there are no qualifying stalls", async () => {
  const view = await render(
    <StallSpotlightSection
      items={[]}
      cardWidth={340}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  assert.equal(view.findByTestId("stall-spotlight-section"), null);
  assert.doesNotMatch(view.text(), /Featured stalls/);
  await view.unmount();
});

function section(items: StallSpotlightItem[]) {
  return (
    <StallSpotlightSection
      items={items}
      cardWidth={340}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />
  );
}

async function failPhoto(target: HTMLElement | null) {
  const image = target?.querySelector<HTMLElement & { __triggerError?: () => void }>("[data-uri]");
  assert.ok(image?.__triggerError);
  await act(async () => {
    image.__triggerError?.();
  });
}

test("a lost fifth photo hides that card, then its section, until fresh images arrive", async () => {
  const items = [makeItem(1), makeItem(2)];
  const view = await render(section(items));
  await failPhoto(view.findByTestId("stall-spotlight-dish-spot-1-d2"));
  assert.equal(view.findByTestId("stall-spotlight-card-spot-1"), null);
  assert.ok(view.findByTestId("stall-spotlight-card-spot-2"));
  await failPhoto(view.findByTestId("stall-spotlight-hero-spot-2"));
  assert.equal(view.findByTestId("stall-spotlight-section"), null);
  await view.rerender(section([makeItem(1), makeItem(2)]));
  assert.equal(view.findByTestId("stall-spotlight-section"), null);
  const fresh = makeItem(2);
  fresh.heroImageUrl = "https://cdn.example.com/spot-2-new-cover.jpg";
  fresh.isVenueCover = true;
  await view.rerender(section([fresh]));
  assert.ok(view.findByTestId("stall-spotlight-card-spot-2"));
  await view.unmount();
});

test("a broken stall cover promotes a dish and preserves four other tiles", async () => {
  const item = makeItem(1);
  item.isVenueCover = true;
  item.heroImageUrl = "https://cdn.example.com/spot-1-cover.jpg";
  item.stripDishes.unshift(item.heroDish);
  const view = await render(section([item]));
  await failPhoto(view.findByTestId("stall-spotlight-hero-spot-1"));
  assert.ok(view.findByLabel(/Open Spotlight Stall 1, Dish 1-1/));
  assert.equal(view.findByTestId("stall-spotlight-dish-spot-1-d1"), null);
  for (const n of [2, 3, 4, 5]) assert.ok(view.findByTestId(`stall-spotlight-dish-spot-1-d${n}`));
  await failPhoto(view.findByTestId("stall-spotlight-hero-spot-1"));
  assert.equal(view.findByTestId("stall-spotlight-section"), null);
  await view.unmount();
});

test("a broken tile drops out alone when five other photos remain", async () => {
  const item = makeItem(1);
  item.isVenueCover = true;
  item.heroImageUrl = "https://cdn.example.com/spot-1-cover.jpg";
  item.stripDishes.unshift(item.heroDish);
  const view = await render(section([item]));
  await failPhoto(view.findByTestId("stall-spotlight-dish-spot-1-d3"));
  assert.equal(view.findByTestId("stall-spotlight-dish-spot-1-d3"), null);
  assert.ok(view.findByTestId("stall-spotlight-dish-spot-1-d4"));
  assert.equal(
    view.findByTestId("stall-spotlight-hero-spot-1")?.getAttribute("aria-label"),
    "Open Spotlight Stall 1",
  );
  await view.unmount();
});
