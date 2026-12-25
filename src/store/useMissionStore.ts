/**
 * useMissionStore — Weekly Discovery Missions
 *
 * Manages the current week's active missions and the user's progress on each.
 * Mission completion triggers Food Cred awards via useFoodCredStore.
 *
 * Repository-backed: mock mode keeps local demo state, while Supabase mode
 * reads `weekly_missions` / `user_mission_progress` and increments through RPC.
 */

import { create } from "zustand";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { useFoodCredStore } from "./useFoodCredStore";
import type { MissionType, UserMissionProgress, WeeklyMission } from "@/types/domain";

// ─── State Interface ──────────────────────────────────────────────────────────

interface MissionState {
  missions: WeeklyMission[];
  /** Map of missionId → progress */
  progressMap: Record<string, UserMissionProgress>;
  isLoaded: boolean;
  loadedKey: string | null;

  // Queries
  getMission: (missionId: string) => WeeklyMission | null;
  getProgress: (missionId: string) => UserMissionProgress | null;
  /** Missions the user has fully completed this week */
  getCompletedMissions: () => WeeklyMission[];
  /** Missions still in progress */
  getActiveMissions: () => WeeklyMission[];

  // Actions
  loadMissions: (userId: string) => Promise<void>;
  /**
   * Increment progress for all active missions matching the given missionType.
   * Automatically completes missions and awards cred when the threshold is reached.
   */
  incrementProgress: (userId: string, missionType: MissionType) => Promise<void>;
  _reset: () => void;
}

function currentAccountSubject(): string {
  const { useProfileStore } = require("./useProfileStore") as typeof import("./useProfileStore");
  return useProfileStore.getState().profile.id;
}

/** A user's mission cache rolls over on Monday in Singapore. */
export function singaporeMissionWeekKey(userId: string, now = new Date()): string {
  const singapore = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  singapore.setUTCDate(singapore.getUTCDate() - ((singapore.getUTCDay() + 6) % 7));
  return `${userId}:${singapore.toISOString().slice(0, 10)}`;
}

let missionGeneration = 0;
let loadedSubject: string | null = null;
let missionLoad: {
  key: string;
  subject: string;
  generation: number;
  promise: Promise<void>;
} | null = null;
let mutationQueue = Promise.resolve();

// ─── Store ────────────────────────────────────────────────────────────────────

export const useMissionStore = create<MissionState>()((set, get) => ({
  missions: [],
  progressMap: {},
  isLoaded: false,
  loadedKey: null,

  getMission: (missionId) => get().missions.find((m) => m.id === missionId) ?? null,

  getProgress: (missionId) => get().progressMap[missionId] ?? null,

  getCompletedMissions: () => get().missions.filter((m) => !!get().progressMap[m.id]?.completedAt),

  getActiveMissions: () => get().missions.filter((m) => !get().progressMap[m.id]?.completedAt),

  loadMissions: (userId) => {
    const key = singaporeMissionWeekKey(userId);
    const subject = currentAccountSubject();
    if (get().isLoaded && get().loadedKey === key && loadedSubject === subject)
      return Promise.resolve();
    if (
      missionLoad?.key === key &&
      missionLoad.subject === subject &&
      missionLoad.generation === missionGeneration
    ) {
      return missionLoad.promise;
    }
    const generation = ++missionGeneration;
    loadedSubject = subject;
    mutationQueue = Promise.resolve();
    set({ missions: [], progressMap: {}, isLoaded: false, loadedKey: key });
    const isCurrent = () => generation === missionGeneration && currentAccountSubject() === subject;
    const promise = (async () => {
      try {
        const repo = getDataRepository();
        const missions: WeeklyMission[] = (await repo.listActiveMissions?.()) ?? [];
        if (!isCurrent()) return;
        const progressList: UserMissionProgress[] =
          (await repo.listUserMissionProgress?.(userId)) ?? [];
        if (!isCurrent()) return;
        const progressMap: Record<string, UserMissionProgress> = {};
        for (const progress of progressList) progressMap[progress.missionId] = progress;
        for (const mission of missions) {
          if (!progressMap[mission.id]) {
            progressMap[mission.id] = { userId, missionId: mission.id, currentCount: 0 };
          }
        }
        set({ missions, progressMap, isLoaded: true });
      } finally {
        if (missionLoad?.generation === generation) missionLoad = null;
      }
    })();
    missionLoad = { key, subject, generation, promise };
    return promise;
  },

  incrementProgress: async (userId, missionType) => {
    const subject = currentAccountSubject();
    const key = singaporeMissionWeekKey(userId);
    const loading = get().loadMissions(userId);
    // Capture ownership before awaiting; an old caller must not adopt a replacement load.
    const generation = missionGeneration;
    const isCurrent = () =>
      generation === missionGeneration &&
      currentAccountSubject() === subject &&
      get().loadedKey === key &&
      key === singaporeMissionWeekKey(userId) &&
      get().isLoaded;
    await loading;
    if (!isCurrent()) return;
    const operation = mutationQueue
      .catch(() => undefined)
      .then(async () => {
        if (!isCurrent()) return;
        const repo = getDataRepository();
        if (repo.incrementMissionProgress) {
          await repo.incrementMissionProgress(userId, missionType);
          if (!isCurrent()) return;
          const [missions, progressList, cred] = await Promise.all([
            repo.listActiveMissions?.() ?? Promise.resolve(get().missions),
            repo.listUserMissionProgress?.(userId) ??
              Promise.resolve(Object.values(get().progressMap)),
            repo.getUserFoodCred?.(userId) ?? Promise.resolve(null),
          ]);
          const progressMap: Record<string, UserMissionProgress> = {};
          for (const progress of progressList) {
            progressMap[progress.missionId] = progress;
          }
          if (!isCurrent()) return;
          set({ missions, progressMap, isLoaded: true });
          if (cred) {
            useFoodCredStore.setState({
              totalPoints: cred.totalPoints,
              levelIndex: cred.levelIndex,
              isLoaded: true,
            });
          }
          return;
        }

        const { missions, progressMap } = get();
        const matchingMissions = missions.filter(
          (m) => m.missionType === missionType && !progressMap[m.id]?.completedAt,
        );

        if (matchingMissions.length === 0) return;

        const newProgressMap = { ...progressMap };

        for (const mission of matchingMissions) {
          const existing = newProgressMap[mission.id] ?? {
            userId,
            missionId: mission.id,
            currentCount: 0,
          };

          const newCount = existing.currentCount + 1;
          const isNowComplete = newCount >= mission.requirementCount;

          const updated: UserMissionProgress = {
            ...existing,
            currentCount: newCount,
            completedAt: isNowComplete ? new Date().toISOString() : existing.completedAt,
          };

          newProgressMap[mission.id] = updated;

          if (isNowComplete && !existing.completedAt) {
            // Award mission completion cred
            await useFoodCredStore.getState().awardPoints("mission_completed", mission.id);
            if (!isCurrent()) return;
            // Award mission-specific bonus on top (via direct totalPoints bump)
            if (mission.rewardType === "food_cred" && mission.rewardValue > 0) {
              useFoodCredStore.setState((s) => ({
                totalPoints: s.totalPoints + mission.rewardValue,
                lastEarnedPoints: mission.rewardValue,
              }));
            }

            trackAnalyticsEvent("mission_completed", {
              mission_id: mission.id,
              mission_title: mission.title,
              reward_type: mission.rewardType,
              reward_value: mission.rewardValue,
            });
          }
        }

        if (isCurrent()) set({ progressMap: newProgressMap });
      });
    mutationQueue = operation.catch(() => undefined);
    await operation;
  },

  _reset: () => {
    missionGeneration += 1;
    missionLoad = null;
    loadedSubject = null;
    mutationQueue = Promise.resolve();
    set({ missions: [], progressMap: {}, isLoaded: false, loadedKey: null });
  },
}));
