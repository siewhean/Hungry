import assert from "node:assert/strict";
import test from "node:test";

import { getDataRepository } from "@/lib/services/serviceProvider";
import { useFoodCredStore } from "./useFoodCredStore";
import { useMissionStore } from "./useMissionStore";

test("useMissionStore delegates incrementProgress and syncs FoodCred when repository supports it", async () => {
  const repo = getDataRepository() as unknown as {
    incrementMissionProgress?: (userId: string, missionType: string) => Promise<void>;
    listActiveMissions?: () => Promise<unknown[]>;
    listUserMissionProgress?: (userId: string) => Promise<unknown[]>;
    getUserFoodCred?: (
      userId: string,
    ) => Promise<{ totalPoints: number; levelIndex: number } | null>;
  };
  const origIncrement = repo.incrementMissionProgress;
  const origMissions = repo.listActiveMissions;
  const origProgress = repo.listUserMissionProgress;
  const origCred = repo.getUserFoodCred;

  let incremented = false;
  repo.listActiveMissions = async () => [
    {
      id: "m-repo-1",
      title: "Try 1 stall",
      description: "Try a stall",
      missionType: "mark_tried",
      targetCount: 1,
      rewardPoints: 10,
      isActive: true,
    },
  ];
  repo.listUserMissionProgress = async (userId: string) => [
    { userId, missionId: "m-repo-1", currentCount: incremented ? 1 : 0 },
  ];
  repo.incrementMissionProgress = async () => {
    incremented = true;
  };
  repo.getUserFoodCred = async () => ({ totalPoints: 42, levelIndex: 2 });

  try {
    useMissionStore.setState({ missions: [], progressMap: {}, isLoaded: false, loadedKey: null });
    await useMissionStore.getState().loadMissions("user-mission-cov");
    await useMissionStore.getState().incrementProgress("user-mission-cov", "mark_tried");
    assert.equal(incremented, true);
    assert.equal(useMissionStore.getState().progressMap["m-repo-1"]?.currentCount, 1);
    assert.equal(useFoodCredStore.getState().totalPoints, 42);
  } finally {
    repo.incrementMissionProgress = origIncrement;
    repo.listActiveMissions = origMissions;
    repo.listUserMissionProgress = origProgress;
    repo.getUserFoodCred = origCred;
    useMissionStore.setState({ missions: [], progressMap: {}, isLoaded: false, loadedKey: null });
  }
});
