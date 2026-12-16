import assert from "node:assert/strict";
import { act } from "react";
import test from "node:test";

import { getWeeklyPicksCacheKey, getWeeklyPicksKey } from "@/features/home/weeklyPicks";
import { dishes } from "@/lib/services/mock/data";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { useWeeklyPicksStore } from "@/store/useWeeklyPicksStore";
import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { DietaryFlag } from "@/types/domain";
import { WeeklyPicksRail } from "./WeeklyPicksRail";

test("weekly picks use a mounted profile's new filters to refill the cache", async () => {
  await enterScenario("user");
  const profile = useProfileStore.getState().profile;
  const profileWithoutFilters = { ...profile, dietaryPreferences: [], reviewedDishIds: [] };
  const repository = getDataRepository();
  const { searchDishes, getDishById } = repository;
  const noLongerEligible = { ...dishes[0], dietaryFlags: [] };
  const eligible = { ...dishes[1], dietaryFlags: ["halal" as const] };
  const calls: DietaryFlag[][] = [];
  const previousPicks = useWeeklyPicksStore.getState().stored;
  try {
    repository.searchDishes = (filters) => {
      calls.push([...filters.dietaryFlags]);
      return [noLongerEligible, eligible];
    };
    repository.getDishById = (id) => [noLongerEligible, eligible].find((dish) => dish.id === id);
    const week = getWeeklyPicksKey();
    useProfileStore.setState({ profile: profileWithoutFilters });
    useWeeklyPicksStore.getState().save({
      key: getWeeklyPicksCacheKey(profile.id, week, []),
      personalised: false,
      picks: [{ dishId: noLongerEligible.id, explanation: "Saved pick" }],
    });
    await render(
      <WeeklyPicksRail horizontalPadding={0} onOpenDish={() => {}} onDecideForMe={() => {}} />,
    );
    assert.equal(calls.length, 0, "reuse the valid weekly cache");

    await act(async () => {
      useProfileStore.setState({
        profile: { ...profileWithoutFilters, dietaryPreferences: ["halal"] },
      });
    });
    assert.deepEqual(calls, [["halal"]]);
    const next = useWeeklyPicksStore.getState().stored;
    assert.equal(next?.key, getWeeklyPicksCacheKey(profile.id, week, ["halal"]));
    assert.deepEqual(
      next?.picks.map((pick) => pick.dishId),
      [eligible.id],
    );
  } finally {
    await cleanup();
    repository.searchDishes = searchDishes;
    repository.getDishById = getDishById;
    useProfileStore.setState({ profile });
    useWeeklyPicksStore.setState({ stored: previousPicks });
  }
});
