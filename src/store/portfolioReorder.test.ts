// Moving items in a list: a failed move puts back what the server has, never what an older or
// newer move showed. Runs the real store over the mock service with a controllable reorder write.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { getHungryService, setMockServiceProvider } from "@/lib/services/serviceProvider";
import { usePortfolioStore } from "@/store/usePortfolioStore";

const service = () => getHungryService().portfolio;
let originalReorder: ReturnType<typeof service>["reorderPortfolioItems"];

beforeEach(() => {
  setMockServiceProvider();
  usePortfolioStore.getState()._reset();
  originalReorder = service().reorderPortfolioItems;
});
afterEach(() => {
  service().reorderPortfolioItems = originalReorder;
});

/** A list of three dishes: its id and the item ids in order. */
async function threeDishList() {
  const store = usePortfolioStore.getState();
  const list = await store.createPortfolio({
    name: `Reorder ${Date.now()}`,
    type: "ranking",
    visibility: "private",
  });
  const ids: string[] = [];
  for (const dishId of ["dish-laksa", "dish-chicken-rice", "dish-satay"]) {
    ids.push((await store.addItem({ portfolioId: list.id, itemType: "dish", dishId })).id);
  }
  return { listId: list.id, ids: ids as [string, string, string] };
}

const shownOrder = (listId: string) =>
  usePortfolioStore.getState().items[listId].map((item) => item.id);
const savedOrder = async (listId: string) =>
  (await service().getPortfolioItems(listId)).map((item) => item.id);
/** Each call takes the next step: "fail" is a dropped connection, "save" the normal write. */
function reorderSteps(...steps: ("fail" | "save")[]) {
  service().reorderPortfolioItems = async (...args) => {
    if (steps.shift() === "fail") throw new Error("Network request failed");
    return originalReorder.apply(service(), args);
  };
}
const reorder = (listId: string, ids: string[]) =>
  usePortfolioStore.getState().reorderItems(listId, ids);

test("a failed move is put back even while an older conflict notice is still on screen", async () => {
  const { listId, ids } = await threeDishList();
  const [a, b, c] = ids;
  usePortfolioStore.setState({
    conflicts: {
      [listId]: {
        portfolioId: listId,
        localUpdatedAt: "1",
        remoteUpdatedAt: "2",
        message: "This portfolio changed elsewhere.",
        detectedAt: "2",
      },
    },
  });
  reorderSteps("fail");
  await assert.rejects(reorder(listId, [b, a, c]), /Network request failed/);
  assert.deepEqual(shownOrder(listId), [a, b, c]);
});

test("a failed first move does not undo the newer one that saves", async () => {
  const { listId, ids } = await threeDishList();
  const [a, b, c] = ids;
  reorderSteps("fail", "save");
  const first = assert.rejects(reorder(listId, [b, a, c]));
  const second = reorder(listId, [b, c, a]);
  await Promise.all([first, second]);
  assert.deepEqual(await savedOrder(listId), [b, c, a]);
  assert.deepEqual(shownOrder(listId), [b, c, a]);
});

test("when both moves fail the list goes back to the order the server has", async () => {
  const { listId, ids } = await threeDishList();
  const [a, b, c] = ids;
  reorderSteps("fail", "fail");
  await Promise.all([
    assert.rejects(reorder(listId, [b, a, c])),
    assert.rejects(reorder(listId, [b, c, a])),
  ]);
  assert.deepEqual(shownOrder(listId), [a, b, c]);

  // The first one saves, the second fails: back to the first one's order.
  reorderSteps("save", "fail");
  const saved = reorder(listId, [b, a, c]);
  await Promise.all([saved, assert.rejects(reorder(listId, [b, c, a]))]);
  assert.deepEqual(shownOrder(listId), [b, a, c]);
  assert.deepEqual(await savedOrder(listId), [b, a, c]);
});

test("a failed move never brings back an item removed meanwhile", async () => {
  const { listId, ids } = await threeDishList();
  const [a, b, c] = ids;
  await usePortfolioStore.getState().deleteItem(c, listId);
  reorderSteps("fail");
  await assert.rejects(reorder(listId, [b, a]));
  assert.deepEqual(shownOrder(listId), [a, b]);
});

test("moves waiting behind a conflict are dropped, so someone else's order stays", async () => {
  const { listId, ids } = await threeDishList();
  const [a, b, c] = ids;
  // Someone else moves the last dish to the top; the mock's version is a millisecond clock.
  await new Promise((resolve) => setTimeout(resolve, 5));
  await service().reorderPortfolioItems(listId, [c, a, b]);

  await Promise.all([
    assert.rejects(reorder(listId, [b, a, c]), /changed elsewhere/),
    assert.rejects(reorder(listId, [b, c, a]), /changed elsewhere/),
  ]);
  assert.deepEqual(await savedOrder(listId), [c, a, b]);
  assert.deepEqual(shownOrder(listId), [c, a, b]);
});
