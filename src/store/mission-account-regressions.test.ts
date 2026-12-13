import assert from "node:assert/strict";
import test from "node:test";
import { MOCK_ACTIVE_MISSIONS } from "@/constants/missionTemplates";
import {
  mockStallInteractions,
  mockUserMissionProgress,
  userProfile,
} from "@/lib/services/mock/data";
import { hungryService } from "@/lib/services/mock/mockService";
import { dataRepositoryMock } from "@/lib/services/mock/repositories";
import { resetServiceProvider, setServiceProvider } from "@/lib/services/serviceProvider";
import type { DataRepository } from "@/lib/services/types";
import { useFoodCredStore } from "./useFoodCredStore";
import { useProfileStore } from "./useProfileStore";
import { singaporeMissionWeekKey, useMissionStore } from "./useMissionStore";
import { useStallInteractionStore } from "./useStallInteractionStore";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function repository(overrides: Partial<DataRepository>) {
  setServiceProvider({
    mode: "mock",
    service: hungryService,
    similarityScore: () => 1,
    repository: { ...dataRepositoryMock, ...overrides },
  });
}
const mission = MOCK_ACTIVE_MISSIONS.find((m) => m.id === mockUserMissionProgress[0].missionId)!;
const initialProgress = mockUserMissionProgress[0];
const originalAward = useFoodCredStore.getState().awardPoints;
const originalProfile = useProfileStore.getState().profile;
const replacementId = `${userProfile.id}-replacement`;
const flush = () => new Promise<void>((done) => setImmediate(done));

test.beforeEach(() => {
  useMissionStore.getState()._reset();
  useStallInteractionStore.getState()._reset();
  useProfileStore.setState({ profile: { ...originalProfile, id: userProfile.id } });
});
test.afterEach(() => {
  useMissionStore.getState()._reset();
  useStallInteractionStore.getState()._reset();
  useFoodCredStore.getState()._reset();
  useFoodCredStore.setState({ awardPoints: originalAward });
  useProfileStore.setState({ profile: originalProfile });
  resetServiceProvider();
});

test("CR-S10: a delayed load cannot populate a replacement account or launch its mutation", async () => {
  const firstLoad = deferred<typeof MOCK_ACTIVE_MISSIONS>();
  const mutationUsers: string[] = [];
  let loads = 0;
  repository({
    listActiveMissions: () => (++loads === 1 ? firstLoad.promise : Promise.resolve([mission])),
    listUserMissionProgress: async () => [],
    incrementMissionProgress: async (userId) => {
      mutationUsers.push(userId);
    },
  });
  const increment = useMissionStore
    .getState()
    .incrementProgress(userProfile.id, mission.missionType);
  useMissionStore.getState()._reset();
  useProfileStore.setState({ profile: { ...originalProfile, id: replacementId } });
  await useMissionStore.getState().loadMissions(replacementId);
  firstLoad.resolve([mission]);
  await increment;
  assert.deepEqual(mutationUsers, []);
  assert.equal(useMissionStore.getState().progressMap[mission.id].userId, replacementId);
  assert.equal(useMissionStore.getState().progressMap[mission.id].currentCount, 0);
});

test("CR-S10: concurrent loads join only their account and Singapore week", async () => {
  const pending = deferred<typeof MOCK_ACTIVE_MISSIONS>();
  let loads = 0;
  repository({
    listActiveMissions: () => {
      loads += 1;
      return pending.promise;
    },
    listUserMissionProgress: async () => [],
  });
  const one = useMissionStore.getState().loadMissions(userProfile.id);
  const two = useMissionStore.getState().loadMissions(userProfile.id);
  assert.equal(loads, 1);
  pending.resolve([mission]);
  await Promise.all([one, two]);
  assert.equal(useMissionStore.getState().isLoaded, true);
  const sunday = new Date("2026-11-15T15:59:59Z");
  const monday = new Date("2026-11-15T16:00:00Z");
  assert.notEqual(
    singaporeMissionWeekKey(userProfile.id, sunday),
    singaporeMissionWeekKey(userProfile.id, monday),
  );
  assert.notEqual(singaporeMissionWeekKey(userProfile.id), singaporeMissionWeekKey(replacementId));
  await useMissionStore.getState().loadMissions(replacementId);
  assert.equal(loads, 2);
});

test("CR-S10: an old server increment cannot replace the new account's missions or cred", async () => {
  const mutation = deferred<void>();
  let reads = 0;
  repository({
    listActiveMissions: async () => {
      reads += 1;
      return [mission];
    },
    listUserMissionProgress: async () => [],
    incrementMissionProgress: () => mutation.promise,
  });
  const increment = useMissionStore
    .getState()
    .incrementProgress(userProfile.id, mission.missionType);
  await flush();
  useMissionStore.getState()._reset();
  useProfileStore.setState({ profile: { ...originalProfile, id: replacementId } });
  useFoodCredStore.setState({ totalPoints: 0 });
  mutation.resolve();
  await increment;
  assert.equal(reads, 1);
  assert.equal(useMissionStore.getState().isLoaded, false);
  assert.equal(useFoodCredStore.getState().totalPoints, 0);
});

test("CR-S11: concurrent local completion grants the variable bonus once", async () => {
  const reward = deferred<number>();
  let awards = 0;
  repository({
    incrementMissionProgress: undefined,
    awardFoodCred: undefined,
    listActiveMissions: async () => [mission],
    listUserMissionProgress: async () => [initialProgress],
  });
  useFoodCredStore.setState({
    totalPoints: 0,
    awardPoints: async () => {
      awards += 1;
      return reward.promise;
    },
  });
  const first = useMissionStore.getState().incrementProgress(userProfile.id, mission.missionType);
  const second = useMissionStore.getState().incrementProgress(userProfile.id, mission.missionType);
  await flush();
  assert.equal(awards, 1);
  reward.resolve(0);
  await Promise.all([first, second]);
  assert.equal(awards, 1);
  assert.equal(useFoodCredStore.getState().totalPoints, mission.rewardValue);
  assert.equal(
    useMissionStore.getState().progressMap[mission.id].currentCount,
    mission.requirementCount,
  );
  assert.ok(useMissionStore.getState().progressMap[mission.id].completedAt);
});

test("CR-S11: two qualifying incomplete local actions are not lost", async () => {
  repository({
    incrementMissionProgress: undefined,
    awardFoodCred: undefined,
    listActiveMissions: async () => [mission],
    listUserMissionProgress: async () => [],
  });
  await Promise.all([
    useMissionStore.getState().incrementProgress(userProfile.id, mission.missionType),
    useMissionStore.getState().incrementProgress(userProfile.id, mission.missionType),
  ]);
  assert.equal(useMissionStore.getState().progressMap[mission.id].currentCount, 2);
});

test("CR-S11: resetting during an award prevents the old variable bonus from landing", async () => {
  const reward = deferred<number>();
  repository({
    incrementMissionProgress: undefined,
    listActiveMissions: async () => [mission],
    listUserMissionProgress: async () => [initialProgress],
  });
  useFoodCredStore.setState({ totalPoints: 0, awardPoints: () => reward.promise });
  const increment = useMissionStore
    .getState()
    .incrementProgress(userProfile.id, mission.missionType);
  await flush();
  useMissionStore.getState()._reset();
  useFoodCredStore.getState()._reset();
  reward.resolve(0);
  await increment;
  assert.equal(useFoodCredStore.getState().totalPoints, 0);
  assert.deepEqual(useMissionStore.getState().progressMap, {});
});

test("CR-S15: an old review response cannot repopulate reset state", async () => {
  const pending = deferred<(typeof mockStallInteractions)[number]>();
  repository({ upsertStallInteraction: () => pending.promise });
  const fixture = mockStallInteractions[1];
  const marking = useStallInteractionStore.getState().markReviewed(fixture.userId, fixture.stallId);
  useStallInteractionStore.getState()._reset();
  pending.resolve({ ...fixture, isReviewed: true });
  await assert.rejects(marking, /account changed/);
  assert.deepEqual(useStallInteractionStore.getState().interactions, {});
});

test("CR-S15: changing the profile subject rejects a late response without relying on reset", async () => {
  const pending = deferred<(typeof mockStallInteractions)[number]>();
  repository({ upsertStallInteraction: () => pending.promise });
  const fixture = mockStallInteractions[1];
  const marking = useStallInteractionStore.getState().markReviewed(fixture.userId, fixture.stallId);
  useProfileStore.setState({ profile: { ...originalProfile, id: replacementId } });
  useStallInteractionStore.setState({ interactions: {} });
  pending.resolve({ ...fixture, isReviewed: true });
  await assert.rejects(marking, /account changed/);
  assert.deepEqual(useStallInteractionStore.getState().interactions, {});
});
