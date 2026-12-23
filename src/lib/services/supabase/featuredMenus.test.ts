import assert from "node:assert/strict";
import test from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

test("Featured keeps only photos with linked dietary evidence from the batch", async () => {
  const { listDishesForVenuesViaBatch } = await import("./supabaseRepository");
  const { dishes, venues } = await import("@/lib/services/mock/data");
  const { selectTopPhotoRichStalls } = await import("@/features/discover/stallSpotlight");
  const venue = { ...venues[0]!, imageUrl: undefined };
  const menu = dishes.slice(0, 6);
  let withEvidence = true;
  let approved = true;
  fake.tables.dishes = () => ({
    data: menu.map(({ id, name, price }, index) => ({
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
  approved = false;
  assert.deepEqual(await load(), []);
  approved = true;
  withEvidence = false;
  assert.deepEqual(await load(), []);
});
