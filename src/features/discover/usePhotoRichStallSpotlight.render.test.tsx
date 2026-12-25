import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { usePhotoRichStallSpotlight } from "@/features/discover/usePhotoRichStallSpotlight";
import { dishes, venues } from "@/lib/services/mock/data";
import { getHungryService } from "@/lib/services/serviceProvider";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

test("a changed feed immediately drops the old menu and a failed refresh uses local dishes alone", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listDishesForVenues;
  const venue = { ...venues[0]!, imageUrl: undefined };
  const menu = dishes.slice(0, 5).map((dish, index) => ({
    ...dish,
    venueId: venue.id,
    imageUrl: `https://cdn.example.com/${index}.jpg`,
    gallery: [],
  }));
  let calls = 0;
  discovery.listDishesForVenues = async () => {
    if (++calls > 1) throw new Error("network failure");
    return { [venue.id]: menu };
  };
  const counts: number[] = [];
  function Probe({ feedKey, localCount = 4 }: { feedKey: string; localCount?: number }) {
    const cards = usePhotoRichStallSpotlight({
      venues: [venue],
      repositoryLookup: { listDishesByVenue: () => menu.slice(0, localCount) },
      dietaryPreferences: [],
      feedKey,
      isSupabaseDataSource: true,
      enabled: true,
    });
    counts.push(cards.length);
    return null;
  }
  try {
    const view = await render(<Probe feedKey="first" />);
    await view.settle();
    assert.equal(counts.at(-1), 1);
    await view.rerender(<Probe feedKey="first" />);
    assert.equal(calls, 1);
    counts.length = 0;
    await view.rerender(<Probe feedKey="second" />);
    await view.rerender(<Probe feedKey="first" />);
    assert.equal(calls, 3);
    assert.ok(counts.length >= 2 && counts.every((count) => count === 0));
    await view.rerender(<Probe feedKey="first" localCount={5} />);
    assert.equal(counts.at(-1), 1);
  } finally {
    discovery.listDishesForVenues = original;
  }
});

test("a growing stall list asks only for the new stalls and keeps the menus already read", async () => {
  const { publishCatalogInvalidation } =
    await import("@/lib/services/supabase/catalogInvalidationBus");
  const discovery = getHungryService().discovery;
  const original = discovery.listDishesForVenues;
  const stalls = [1, 2, 3].map((n) => ({
    ...venues[0]!,
    id: `stall-${n}`,
    name: `Stall ${n}`,
    imageUrl: undefined,
  }));
  const menuOf = (venueId: string) =>
    dishes.slice(0, 5).map((dish, index) => ({
      ...dish,
      id: `${venueId}-${index}`,
      venueId,
      imageUrl: `https://cdn.example.com/${venueId}-${index}.jpg`,
      gallery: [],
    }));
  const asked: string[][] = [];
  let failNext = false;
  discovery.listDishesForVenues = async (ids) => {
    asked.push([...ids]);
    if (failNext) {
      failNext = false;
      throw new Error("network failure");
    }
    return Object.fromEntries(ids.map((id) => [id, menuOf(id)]));
  };
  const counts: number[] = [];
  function Probe({ shown, enabled = true }: { shown: number; enabled?: boolean }) {
    const cards = usePhotoRichStallSpotlight({
      venues: stalls.slice(0, shown),
      repositoryLookup: { listDishesByVenue: () => [] },
      dietaryPreferences: [],
      feedKey: "area",
      isSupabaseDataSource: true,
      enabled,
    });
    counts.push(cards.length);
    return null;
  }
  try {
    const view = await render(<Probe shown={1} />);
    await view.settle();
    assert.deepEqual(asked, [["stall-1"]]);
    assert.equal(counts.at(-1), 1);

    // The full page arrives with more stalls: the card on screen stays while the new ones load.
    counts.length = 0;
    await view.rerender(<Probe shown={2} />);
    await view.settle();
    assert.deepEqual(asked.slice(1), [["stall-2"]]);
    assert.ok(counts.every((count) => count >= 1));
    assert.equal(counts.at(-1), 2);

    // A shorter list, or a filter switched on and off, asks for nothing again.
    await view.rerender(<Probe shown={1} />);
    await view.rerender(<Probe shown={2} enabled={false} />);
    await view.rerender(<Probe shown={2} />);
    await view.settle();
    assert.equal(asked.length, 2);
    assert.equal(counts.at(-1), 2);

    // A failed read is asked for again when the list next changes, not in a loop.
    failNext = true;
    await view.rerender(<Probe shown={3} />);
    await view.settle();
    assert.equal(asked.length, 3);
    await view.rerender(<Probe shown={2} />);
    await view.rerender(<Probe shown={3} />);
    await view.settle();
    assert.deepEqual(asked.slice(2), [["stall-3"], ["stall-3"]]);
    assert.equal(counts.at(-1), 3);

    // The catalogue changed: menus read before it are dropped and read again.
    publishCatalogInvalidation({ reason: "manual_revocation" });
    await view.rerender(<Probe shown={3} />);
    await view.settle();
    assert.equal(asked.length, 5);
    assert.deepEqual([...asked[4]!].sort(), ["stall-1", "stall-2", "stall-3"]);
  } finally {
    discovery.listDishesForVenues = original;
  }
});
