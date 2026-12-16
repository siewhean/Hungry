import assert from "node:assert/strict";
import test from "node:test";

import {
  filterCustomerVisiblePromotions,
  isCustomerVisiblePromotion,
} from "@/features/merchant/customerPromotions";
import { isSoldOut, isStallsPick } from "@/features/merchant/menuSections";
import { hungryService } from "@/lib/services/mock/mockService";
import type { MerchantPromotion } from "@/types/domain";

const OUTLET = "outlet-wonton-mee";
const VENUE_ID = `mock-venue-${OUTLET}`;

test("merchant dish creation, sold-out toggle, and Stall's pick propagate to diner menu reads", async () => {
  const created = await hungryService.merchant.addDish(OUTLET, {
    name: "Char Siu Wonton Noodles (Dry)",
    price: 5.5,
    priceRange: "S$5.50",
    description: "Springy egg noodles with roasted char siu",
  });
  assert.ok(created.id, "addDish creates a dish id");

  try {
    const initialMenu = await hungryService.discovery.listDishesByVenue(VENUE_ID);
    assert.ok(
      initialMenu.some((dish) => dish.id === created.id),
      "diner menu immediately includes newly added merchant dish",
    );

    const soldOutAfter = await hungryService.merchant.toggleSoldOut(OUTLET, created.id, true);
    assert.equal(soldOutAfter, true);
    const soldOutMenu = await hungryService.discovery.listDishesByVenue(VENUE_ID);
    const soldOutDish = soldOutMenu.find((dish) => dish.id === created.id);
    assert.ok(soldOutDish);
    assert.equal(isSoldOut(soldOutDish.availabilityFlags), true);

    await hungryService.merchant.toggleSoldOut(OUTLET, created.id, false);
    await hungryService.merchant.toggleFeatured(OUTLET, created.id, true);
    const featuredMenu = await hungryService.discovery.listDishesByVenue(VENUE_ID);
    const featuredDish = featuredMenu.find((dish) => dish.id === created.id);
    assert.ok(featuredDish);
    assert.equal(isSoldOut(featuredDish.availabilityFlags), false);
    assert.equal(isStallsPick(featuredDish.availabilityFlags), true);
  } finally {
    await hungryService.merchant.deleteDish(OUTLET, created.id);
  }

  const afterDeleteMenu = await hungryService.discovery.listDishesByVenue(VENUE_ID);
  assert.equal(
    afterDeleteMenu.some((dish) => dish.id === created.id),
    false,
    "deleted dish is removed from diner menu",
  );
});

test("merchant temporary closure propagates to diner stall profile and venue summary, then clears", async () => {
  const until = new Date(Date.now() + 3 * 86_400_000).toISOString();

  await hungryService.merchant.updateBusinessProfile(OUTLET, {
    closedUntil: until,
    temporaryClosure: "",
  });

  const closedProfile = await hungryService.discovery.getPublicMerchantProfile(VENUE_ID);
  assert.match(closedProfile?.temporaryClosure ?? "", /^Reopens \d{1,2} \w{3}$/);

  const [pausedVenue] = await hungryService.discovery.getVenuesByIds([VENUE_ID]);
  assert.equal(pausedVenue?.closedUntil, until);

  // Reopen
  await hungryService.merchant.updateBusinessProfile(OUTLET, {
    closedUntil: null,
  });
  const reopenedProfile = await hungryService.discovery.getPublicMerchantProfile(VENUE_ID);
  assert.equal(reopenedProfile?.temporaryClosure, undefined);
});

test("customer promotion filter hides drafts, ended, unavailable, expired, and other-dish offers", () => {
  const now = new Date("2026-12-16T12:00:00.000Z");
  const basePromo: MerchantPromotion = {
    id: "promo-1",
    outletId: OUTLET,
    title: "Lunch Set",
    description: "Includes barley drink",
    discountPercentage: 15,
    status: "active",
    isAvailable: true,
    targetAudience: ["nearby_users"],
    startDate: "2026-12-01T00:00:00.000Z",
    endDate: "2026-12-31T23:59:59.000Z",
    createdAt: "2026-12-01T00:00:00.000Z",
  };

  const outletWide = { ...basePromo, id: "p-wide" };
  const targetDish = { ...basePromo, id: "p-dish", targetDishId: "dish-1" };
  const otherDish = { ...basePromo, id: "p-other-dish", targetDishId: "dish-2" };
  const draftPromo = { ...basePromo, id: "p-draft", status: "draft" as const };
  const endedPromo = { ...basePromo, id: "p-ended", status: "ended" as const };
  const pausedPromo = { ...basePromo, id: "p-paused", isAvailable: false };
  const expiredPromo = {
    ...basePromo,
    id: "p-expired",
    endDate: "2026-12-10T23:59:59.000Z",
  };

  assert.equal(isCustomerVisiblePromotion(outletWide, now), true);
  assert.equal(isCustomerVisiblePromotion(pausedPromo, now), false);
  assert.equal(isCustomerVisiblePromotion(endedPromo, now), false);

  const visibleForDish1 = filterCustomerVisiblePromotions(
    [outletWide, targetDish, otherDish, draftPromo, endedPromo, pausedPromo, expiredPromo],
    { dishId: "dish-1", now },
  );
  assert.deepEqual(
    visibleForDish1.map((promo) => promo.id),
    ["p-wide", "p-dish"],
  );
});

test("merchant reply to a diner interaction can be posted and removed cleanly", async () => {
  const inbox = await hungryService.merchant.getInbox(OUTLET, { limit: 5 });
  assert.ok(inbox.length > 0, "mock merchant inbox has diner interactions");
  const target = inbox[0];
  const originalReply = target.reply;

  try {
    await hungryService.merchant.replyToInteraction(
      target.id,
      "Thank you for visiting! Glad you enjoyed it.",
    );
    const afterReply = await hungryService.merchant.getInbox(OUTLET, { limit: 20 });
    const replied = afterReply.find((item) => item.id === target.id);
    assert.equal(replied?.reply?.text, "Thank you for visiting! Glad you enjoyed it.");
    assert.ok(replied?.reply?.repliedAt, "reply records timestamp");

    await hungryService.merchant.removeInteractionReply(target.id);
    const afterRemove = await hungryService.merchant.getInbox(OUTLET, { limit: 20 });
    const cleared = afterRemove.find((item) => item.id === target.id);
    assert.equal(cleared?.reply, undefined);
  } finally {
    if (originalReply?.text) {
      await hungryService.merchant.replyToInteraction(target.id, originalReply.text);
    }
  }
});

test("scheduled promotions default isAvailable to true and isStallsPick detects featured dishes", async () => {
  const { validateMerchantPromotionInput } = await import(
    "@/features/merchant/promotionValidation"
  );
  const { isStallsPick } = await import("@/features/merchant/menuSections");
  const futureStart = new Date(Date.now() + 86_400_000).toISOString();
  const futureEnd = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const validated = validateMerchantPromotionInput({
    title: "Weekend Promo",
    description: "Special set for diners.",
    startDate: futureStart,
    endDate: futureEnd,
    targetAudience: ["nearby_users"],
    status: "scheduled",
  });
  assert.equal(validated.isAvailable, true);
  assert.equal(isStallsPick(["featured"]), true);
  assert.equal(isStallsPick(["sold_out"]), false);
});
