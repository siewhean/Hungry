import assert from "node:assert/strict";
import test from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

test("Featured keeps only photos with linked dietary evidence from the batch", async () => {
  const { listDishesForVenuesViaBatch } = await import("./supabaseRepository");
  const { dishes, venues } = await import("@/lib/services/mock/data");
  const { selectTopPhotoRichStalls } = await import("@/features/discover/stallSpotlight");
  const venue = { ...venues[0]!, imageUrl: undefined };
  const menu = dishes.filter(({ id }) =>
    [
      "dish-japanese-curry",
      "dish-laksa",
      "dish-kaya-toast",
      "dish-pandan-cake",
      "dish-mala-xiang-guo",
      "dish-truffle-tagliatelle",
    ].includes(id),
  );
  let contradictLabel = false;
  let withEvidence = true;
  let approved = true;
  fake.tables.dishes = () => ({
    data: (contradictLabel ? dishes.slice(0, 6) : menu).map(({ id, name, price }, index) => ({
      id,
      name,
      price,
      venue_id: venue.id,
      menu_approved_for_display: true,
      menu_rights_status: "licensed",
      image_url: `https://cdn.example.com/${id}.jpg`,
      media_approved_for_display: approved,
      media_rights_status: "brand_official",
      dish_images: [],
      dish_dietary_flags: index && withEvidence ? [{ dietary_flags: { slug: "vegetarian" } }] : [],
    })),
    error: null,
  });
  const load = async () =>
    selectTopPhotoRichStalls({
      venues: [venue],
      dishesByVenueId: await listDishesForVenuesViaBatch([venue.id]),
      dietaryPreferences: ["vegetarian"],
    });
  const cards = await load();
  assert.equal(cards.length, 1);
  const card = cards[0]!;
  const shown = [card.heroDish, ...card.stripDishes];
  assert.equal(shown.length, 5);
  assert.ok(shown.every((dish) => dish.id !== menu[0]!.id));
  assert.equal(fake.queries.length, 1);
  assert.match(JSON.stringify(fake.queries), /dish_dietary_flags\(dietary_flags\(slug\)\)/);
  // The original first six mock dishes include chicken and fish. Linked
  // vegetarian tags must not let these count toward the five-photo minimum.
  contradictLabel = true;
  assert.deepEqual(await load(), []);
  contradictLabel = false;
  approved = false;
  assert.deepEqual(await load(), []);
  approved = true;
  withEvidence = false;
  assert.deepEqual(await load(), []);
});

test("Featured quality and rights describe the actual selected gallery photo", async () => {
  const { listDishesForVenuesViaBatch } = await import("./supabaseRepository");
  const { dishes, venues } = await import("@/lib/services/mock/data");
  const venue = venues[0]!;
  const dish = dishes[0]!;
  const galleryPhoto = {
    dish_id: dish.id,
    url: `https://cdn.example.com/${dish.id}-gallery.jpg`,
    sort_order: 1,
    media_approved_for_display: true,
    media_rights_status: "operator_owned",
    hero_eligible: false,
    image_quality_score: 24,
    perceptual_hash: "aaaaaaaaaaaaaaaa",
  };
  fake.tables.dishes = () => ({
    data: [
      {
        id: dish.id,
        name: dish.name,
        price: dish.price,
        venue_id: venue.id,
        menu_approved_for_display: true,
        menu_rights_status: "licensed",
        image_url: `https://cdn.example.com/${dish.id}.jpg`,
        media_approved_for_display: true,
        media_rights_status: "brand_official",
        hero_eligible: true,
        image_quality_score: 96,
        perceptual_hash: "bbbbbbbbbbbbbbbb",
        dish_images: [galleryPhoto],
      },
    ],
    error: null,
  });
  const mapped = (await listDishesForVenuesViaBatch([venue.id]))[venue.id]?.[0];
  assert.ok(mapped);
  assert.equal(mapped.imageUrl, galleryPhoto.url);
  assert.equal(mapped.mediaRightsStatus, galleryPhoto.media_rights_status);
  assert.equal(mapped.heroEligible, galleryPhoto.hero_eligible);
  assert.equal(mapped.imageQualityScore, galleryPhoto.image_quality_score);
  assert.equal(mapped.imagePerceptualHash, galleryPhoto.perceptual_hash);
});
