import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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

test("Featured reads only named columns, and every one exists on the dishes table", async () => {
  const { listDishesForVenuesViaBatch } = await import("./supabaseRepository");
  fake.queries.length = 0;
  fake.tables.dishes = () => ({ data: [], error: null });
  await listDishesForVenuesViaBatch(["venue-columns"]);
  const select = fake
    .queriesOn("dishes")
    .flatMap(({ ops }) => ops.flatMap(([method, args]) => (method === "select" ? [args[0]] : [])));
  assert.equal(select.length, 1);
  const columns = String(select[0])
    .replace(/\w+\((?:[^()]|\([^()]*\))*\)/g, "")
    .match(/[\w*]+/g)!;
  assert.equal(columns.includes("*"), false);
  // One unknown column makes the whole read fail, so each must come from a migration.
  const folder = path.join(process.cwd(), "supabase/migrations");
  const tableSql = fs
    .readdirSync(folder)
    .filter((name) => name.endsWith(".sql"))
    .flatMap(
      (name) =>
        fs
          .readFileSync(path.join(folder, name), "utf8")
          .replace(/--.*/g, "")
          .match(
            /(?:alter table (?:if exists )?(?:only )?|create table (?:if not exists )?)(?:public\.)?dishes\s[^;]*;/gi,
          ) ?? [],
    )
    .join("\n");
  for (const column of columns) {
    assert.match(tableSql, new RegExp(`\\b${column}\\b`), `dishes.${column}`);
  }
});
