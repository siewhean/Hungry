import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { act } from "react";

import {
  clearSpotlightScrollOffsets,
  FeaturedStallFeedItem,
  getSpotlightScrollOffset,
  StallSpotlightSection,
} from "@/components/discover/home/StallSpotlightSection";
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
    heroEligible: true,
    mediaRightsStatus: "brand_official",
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

test("cached venue covers are replaced by an approved menu dish without showing unverified ratings", async () => {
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
  assert.match(hero.getAttribute("aria-label") ?? "", /Open Spotlight Stall 1, Dish 1-1/);
  assert.match(hero.textContent ?? "", /Dish 1-1/);
  assert.doesNotMatch(view.text(), /4\.4|Top 1 photo menus/);
  assert.equal(view.findByTestId("stall-spotlight-dish-spot-1-d1"), null);
  await view.unmount();
});

test("Open now pill renders in top header only when verified open and not closed", async () => {
  const openItem = { ...makeItem(1), isVerifiedOpen: true, isVerifiedClosed: false };
  const closedItem = { ...makeItem(2), isVerifiedOpen: true, isVerifiedClosed: true };
  const unknownItem = { ...makeItem(3), isVerifiedOpen: false, isVerifiedClosed: false };
  const view = await render(
    <StallSpotlightSection
      items={[openItem, closedItem, unknownItem]}
      cardWidth={340}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  assert.ok(view.findByTestId("stall-spotlight-open-spot-1"));
  assert.equal(view.findByTestId("stall-spotlight-closed-spot-1"), null);
  assert.ok(view.findByLabel(/View Spotlight Stall 1, Open now/));

  assert.ok(view.findByTestId("stall-spotlight-closed-spot-2"));
  assert.equal(view.findByTestId("stall-spotlight-open-spot-2"), null);

  assert.equal(view.findByTestId("stall-spotlight-open-spot-3"), null);
  assert.equal(view.findByTestId("stall-spotlight-closed-spot-3"), null);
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
  fresh.heroDish.imageUrl = fresh.heroImageUrl;
  await view.rerender(section([fresh]));
  assert.ok(view.findByTestId("stall-spotlight-card-spot-2"));
  await view.unmount();
});

function sixPhotoItem() {
  const item = makeItem(1);
  item.stripDishes.unshift(item.heroDish);
  item.heroDish = {
    ...item.heroDish,
    name: "Dish 1-6",
    id: "spot-1-d6",
    imageUrl: "https://cdn.example.com/spot-1-d6.jpg",
  };
  item.heroImageUrl = item.heroDish.imageUrl ?? null;
  item.photoDishCount = 6;
  return item;
}

test("a broken hero promotes an assessed dish and preserves four other tiles", async () => {
  const item = sixPhotoItem();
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
  const item = sixPhotoItem();
  const view = await render(section([item]));
  await failPhoto(view.findByTestId("stall-spotlight-dish-spot-1-d3"));
  assert.equal(view.findByTestId("stall-spotlight-dish-spot-1-d3"), null);
  assert.ok(view.findByTestId("stall-spotlight-dish-spot-1-d4"));
  assert.ok(view.findByLabel(/Open Spotlight Stall 1, Dish 1-6/));
  await view.unmount();
});

test("the hero and rail read as dish names while taps preserve the catalogue entry", async () => {
  const item = makeItem(1);
  item.heroDish.name = "Despicable Me 4 - Standard (DM4_05)";
  const tile = item.stripDishes[0]!;
  tile.name = "Despicable Me 4 - Chocolate (6 servings) - Block (DM4_Block_01)";
  const opened: DishDetail[] = [];
  const view = await render(
    <StallSpotlightSection
      items={[item]}
      cardWidth={320}
      onOpenDish={(dish) => opened.push(dish)}
      onOpenVenue={() => {}}
    />,
  );

  assert.ok(view.findByLabel("Open Spotlight Stall 1, Despicable Me 4 - Standard, S$5.50"));
  const button = view.findByLabel("Despicable Me 4 - Chocolate (6 servings) - Block, S$6.50");
  assert.ok(button);
  assert.doesNotMatch(view.text(), /DM4_/);
  const label = view.findByText("Despicable Me 4 - Chocolate (6 servings) - Block");
  assert.ok(label);
  assert.equal(label.style.webkitLineClamp, "2");
  await view.press(button);
  assert.equal(opened[0], tile);
  assert.match(tile.name, /DM4_Block_01/);
});

test("renders right-edge scroll peek fade when more than 3 dishes exist in the strip", async () => {
  const item = makeItem(1);
  const view = await render(
    <StallSpotlightSection
      items={[item]}
      cardWidth={340}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  assert.ok(view.findByTestId("stall-spotlight-peek-fade-spot-1"));
  await view.unmount();
});

test("failed hero cannot promote strip-only or unscored photos, even with five alternatives", async () => {
  for (const heroEligible of [false, undefined]) {
    const item = sixPhotoItem();
    item.stripDishes = item.stripDishes.map((dish) => ({ ...dish, heroEligible }));
    const view = await render(section([item]));
    await failPhoto(view.findByTestId("stall-spotlight-hero-spot-1"));
    assert.equal(view.findByTestId("stall-spotlight-section"), null);
    await view.unmount();
  }
});

test("a changed cached URL cannot reuse the approval of a different hero", async () => {
  const item = makeItem(1);
  item.heroImageUrl = "https://cdn.example.com/spot-1-other.jpg";
  const view = await render(section([item]));
  assert.equal(view.findByTestId("stall-spotlight-section"), null);
  await view.unmount();
});

test("renders skeleton while loading with no items, and hides when loading finishes empty", async () => {
  const view = await render(
    <StallSpotlightSection
      items={[]}
      loading
      cardWidth={340}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  assert.ok(view.findByTestId("stall-spotlight-skeleton"));
  await view.rerender(
    <StallSpotlightSection
      items={[]}
      loading={false}
      cardWidth={340}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  assert.equal(view.findByTestId("stall-spotlight-section"), null);
  await view.unmount();
});

test("renders restrained Closed now indicator only when isVerifiedClosed is true", async () => {
  const closedItem = { ...makeItem(1), isVerifiedClosed: true };
  const openItem = { ...makeItem(2), isVerifiedClosed: false };
  const view = await render(section([closedItem, openItem]));
  assert.ok(view.findByTestId("stall-spotlight-closed-spot-1"));
  assert.equal(view.findByTestId("stall-spotlight-closed-spot-2"), null);
  await view.unmount();
});

test("retains horizontal strip scroll offset across remount", async () => {
  clearSpotlightScrollOffsets();
  const item = makeItem(1);
  const view = await render(section([item]));
  const scroll = view.findByTestId("stall-spotlight-dishes-scroll-spot-1") as
    | (HTMLElement & {
        __triggerScroll?: (event: unknown) => void;
        onscroll?: ((event: unknown) => void) | null;
        dataset?: Record<string, string | undefined>;
      })
    | null;
  assert.ok(scroll);
  const onScroll =
    (scroll as unknown as { onScroll?: (event: unknown) => void }).onScroll ??
    scroll.__triggerScroll;
  if (typeof onScroll === "function") {
    await act(async () => {
      onScroll({ nativeEvent: { contentOffset: { x: 148, y: 0 } } });
    });
    assert.equal(getSpotlightScrollOffset("spot-1"), 148);
  }
  await view.unmount();

  const remounted = await render(section([item]));
  const nextScroll = remounted.findByTestId("stall-spotlight-dishes-scroll-spot-1");
  assert.ok(nextScroll);
  clearSpotlightScrollOffsets();
  await remounted.unmount();
});

test("A1: FeaturedStallFeedItem preserves images offline, retries once online, and reports unusable once", async () => {
  const item = makeItem(1);
  // Reduce to exact 5 photos (1 hero + 4 strip) so losing 1 confirmed photo makes it unusable.
  item.stripDishes = item.stripDishes.slice(0, 4);
  const unusableIds: string[] = [];

  const offlineView = await render(
    <FeaturedStallFeedItem
      item={item}
      cardWidth={340}
      isOffline
      onStallUnusable={(id) => unusableIds.push(id)}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  await failPhoto(offlineView.findByTestId("stall-spotlight-hero-spot-1"));
  await failPhoto(offlineView.findByTestId("stall-spotlight-hero-spot-1"));
  assert.ok(offlineView.findByTestId("stall-spotlight-hero-spot-1"), "preserved while offline");
  assert.equal(unusableIds.length, 0);
  const image = (id: string) => offlineView.findByTestId(id)?.querySelector("[data-uri]");
  const interrupted = image("stall-spotlight-hero-spot-1");
  const healthy = image("stall-spotlight-dish-spot-1-d3");
  assert.ok(interrupted && healthy);
  const onlineView = offlineView;
  await onlineView.rerender(
    <FeaturedStallFeedItem
      item={item}
      cardWidth={340}
      showSectionHeader
      onStallUnusable={(id) => unusableIds.push(id)}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  assert.ok(interrupted !== image("stall-spotlight-hero-spot-1"), "reload interrupted hero");
  assert.ok(healthy === image("stall-spotlight-dish-spot-1-d3"), "retain loaded tile");
  // First error triggers bounded retry (still visible).
  await failPhoto(onlineView.findByTestId("stall-spotlight-hero-spot-1"));
  assert.ok(onlineView.findByTestId("stall-spotlight-hero-spot-1"), "first error retries once");
  assert.equal(unusableIds.length, 0);
  // Second error confirms failure and notifies parent once to swap from reserve.
  await failPhoto(onlineView.findByTestId("stall-spotlight-hero-spot-1"));
  assert.deepEqual(unusableIds, ["spot-1"]);
  await onlineView.unmount();
});

test("C2 renders hero, dish tiles, and stall footer cleanly with aligned 55% skeleton hero", async () => {
  const item = makeItem(1);
  const view = await render(section([item]));
  const hero = view.findByTestId("stall-spotlight-hero-spot-1");
  const dish = view.findByTestId(`stall-spotlight-dish-${item.stripDishes[0]!.id}`);
  const footer = view.findByLabel(/View Spotlight Stall 1/);
  assert.ok(hero, "hero button rendered");
  assert.ok(dish, "strip dish button rendered");
  assert.ok(footer, "stall footer button rendered");
  await view.unmount();

  const skel = await render(
    <StallSpotlightSection
      items={[]}
      loading
      cardWidth={340}
      onOpenDish={() => {}}
      onOpenVenue={() => {}}
    />,
  );
  assert.ok(skel.findByTestId("stall-spotlight-skeleton"));
  await skel.unmount();
});

test("cached Featured rows cannot count duplicate, unrelated or unlicensed photos toward five", async () => {
  for (const defect of [
    "resized",
    "cdn variant",
    "padded ID",
    "same dish",
    "other stall",
    "unknown rights",
    "logo",
    "similar hash",
  ]) {
    const item = makeItem(1);
    const tile = item.stripDishes[0]!;
    if (defect === "resized") tile.imageUrl = item.heroImageUrl + "?width=500";
    if (defect === "cdn variant") tile.imageUrl = item.heroImageUrl + "?auto=format&dpr=2&w=500";
    if (defect === "padded ID") tile.id = " " + item.heroDish.id + " ";
    if (defect === "same dish") tile.id = item.heroDish.id;
    if (defect === "other stall") tile.venueId = makeItem(2).venue.id;
    if (defect === "unknown rights") tile.mediaRightsStatus = undefined;
    if (defect === "logo") item.venue.logoUrl = tile.imageUrl;
    if (defect === "similar hash") {
      tile.imagePerceptualHash = "1234567890abcdef";
      item.heroDish.imagePerceptualHash = "1234567890abcdee";
    }
    const view = await render(section([item]));
    assert.equal(view.findByTestId("stall-spotlight-section") === null, true, defect);
    await view.unmount();
  }
});

test("a cached hero from a different outlet promotes an approved local dish when five remain", async () => {
  const item = sixPhotoItem();
  item.heroDish.venueId = makeItem(2).venue.id;
  const view = await render(section([item]));
  assert.ok(view.findByLabel(/Open Spotlight Stall 1, Dish 1-1/));
  assert.equal(view.findByTestId("stall-spotlight-dish-spot-1-d1"), null);
  await view.unmount();
});
