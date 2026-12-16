import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { useMascotStore } from "./useMascotStore";

beforeEach(() => {
  useMascotStore.getState().reset();
});

test("useMascotStore unlocks a costume only after 20 distinct dishes and blocks equipping locked costumes", () => {
  const store = useMascotStore.getState();

  assert.equal(store.equipCostume("laksa"), false);
  assert.equal(useMascotStore.getState().equippedCostumeSlug, null);

  // Repeat same dish 22 times -> still 1/20
  for (let i = 0; i < 22; i += 1) {
    const unlocked = useMascotStore.getState().recordDishTry({
      id: "laksa-same",
      name: "Famous Katong Laksa",
    });
    assert.deepEqual(unlocked, []);
  }
  assert.equal(useMascotStore.getState().triedDishIdsByCostume.laksa?.length, 1);

  // Add 18 more distinct dishes -> 19/20 (locked)
  for (let i = 2; i <= 19; i += 1) {
    useMascotStore.getState().recordDishTry({ id: `laksa-${i}`, name: `Laksa #${i}` });
  }
  assert.equal(useMascotStore.getState().unlockedSlugs.includes("laksa"), false);
  assert.equal(useMascotStore.getState().equipCostume("laksa"), false);

  // 20th distinct dish -> unlocks & sets pendingUnlockSlug
  const newly = useMascotStore.getState().recordDishTry({
    id: "laksa-20",
    name: "Laksa #20",
  });
  assert.deepEqual(newly, ["laksa"]);
  assert.equal(useMascotStore.getState().unlockedSlugs.includes("laksa"), true);
  assert.equal(useMascotStore.getState().pendingUnlockSlug, "laksa");

  // Can now equip and unequip
  assert.equal(useMascotStore.getState().equipCostume("laksa"), true);
  assert.equal(useMascotStore.getState().equippedCostumeSlug, "laksa");

  useMascotStore.getState().dismissUnlockModal();
  assert.equal(useMascotStore.getState().pendingUnlockSlug, null);

  assert.equal(useMascotStore.getState().equipCostume(null), true);
  assert.equal(useMascotStore.getState().equippedCostumeSlug, null);
});

test("reset clears equipped costume and unlock progress on sign-out", () => {
  for (let i = 1; i <= 20; i += 1) {
    useMascotStore.getState().recordDishTry({ id: `mee-siam-${i}`, name: `Mee Siam #${i}` });
  }
  useMascotStore.getState().equipCostume("mee-siam");
  assert.equal(useMascotStore.getState().equippedCostumeSlug, "mee-siam");

  useMascotStore.getState().reset();
  assert.equal(useMascotStore.getState().equippedCostumeSlug, null);
  assert.deepEqual(useMascotStore.getState().unlockedSlugs, []);
  assert.deepEqual(useMascotStore.getState().triedDishIdsByCostume, {});
});

test("two costumes unlocked by the same dish are both celebrated, one after the other", () => {
  let newly: string[] = [];
  for (let i = 1; i <= 20; i += 1) {
    newly = useMascotStore.getState().recordDishTry({
      id: `combo-${i}`,
      name: `Prawn Mee ${i}`,
      tags: ["Hokkien Mee"],
    });
  }
  assert.deepEqual([...newly].sort(), ["hokkien-mee", "prawn-mee"]);
  const first = useMascotStore.getState().pendingUnlockSlug;
  assert.ok(first);
  assert.equal(useMascotStore.getState().pendingUnlockQueue.length, 2);

  useMascotStore.getState().dismissUnlockModal();
  const second = useMascotStore.getState().pendingUnlockSlug;
  assert.ok(second);
  assert.notEqual(second, first);

  useMascotStore.getState().dismissUnlockModal();
  assert.equal(useMascotStore.getState().pendingUnlockSlug, null);
  assert.deepEqual(useMascotStore.getState().pendingUnlockQueue, []);
});
