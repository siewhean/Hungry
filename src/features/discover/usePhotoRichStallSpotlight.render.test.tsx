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
