import assert from "node:assert/strict";
import test from "node:test";

import { getDataRepository } from "@/lib/services/serviceProvider";
import { useFoodCredStore } from "./useFoodCredStore";
import { singaporeMissionWeekKey, useMissionStore } from "./useMissionStore";

test("useMissionStore covers queries, concurrent loadMissions, repo incrementProgress, and fallback", async () => {
  const weekKey = singaporeMissionWeekKey("u1", new Date("2026-12-23T00:00:00Z"));
  assert.match(weekKey, /^u1:2026-12-21$/);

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
    useMissionStore.getState()._reset();
    await Promise.all([
      useMissionStore.getState().loadMissions("user-mission-cov"),
      useMissionStore.getState().loadMissions("user-mission-cov"),
    ]);
    await useMissionStore.getState().loadMissions("user-mission-cov");
    assert.ok(useMissionStore.getState().getMission("m-repo-1"));
    assert.ok(useMissionStore.getState().getProgress("m-repo-1"));
    assert.equal(useMissionStore.getState().getActiveMissions().length, 1);

    await useMissionStore.getState().incrementProgress("user-mission-cov", "mark_tried");
    assert.equal(incremented, true);
    assert.equal(useMissionStore.getState().progressMap["m-repo-1"]?.currentCount, 1);
    assert.equal(useFoodCredStore.getState().totalPoints, 42);

    // Fallback local increment path when repo.incrementMissionProgress is omitted.
    repo.incrementMissionProgress = undefined;
    useMissionStore.getState()._reset();
    await useMissionStore.getState().loadMissions("user-mission-cov");
    await useMissionStore.getState().incrementProgress("user-mission-cov", "mark_tried");
    assert.equal(useMissionStore.getState().getCompletedMissions().length, 0);
  } finally {
    repo.incrementMissionProgress = origIncrement;
    repo.listActiveMissions = origMissions;
    repo.listUserMissionProgress = origProgress;
    repo.getUserFoodCred = origCred;
    useMissionStore.getState()._reset();
  }
});
