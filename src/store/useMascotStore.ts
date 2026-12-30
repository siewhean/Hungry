import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  isValidCostumeSlug,
  recordDistinctDishTry,
  type DishCostumeMatchInput,
} from "@/features/mascot/costumeUnlocks";
import type { AchievementId } from "@/features/achievements/achievements";
import { isValidBaoLook, type BaoLookSlug } from "@/features/mascot/baoLooks";
import type { NoodleCostumeSlug } from "@/features/paywall/munchyCostumeMeta";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import { hungryPersistStorage } from "./persistStorage";

export interface MascotWardrobeHydration {
  equippedCostumeSlug?: NoodleCostumeSlug | null;
  equippedFlairAchievementId?: AchievementId | null;
  triedDishIdsByCostume?: Partial<Record<NoodleCostumeSlug, string[]>>;
  unlockedSlugs?: NoodleCostumeSlug[];
}

export interface MascotState {
  equippedBaoLook: BaoLookSlug;
  equippedCostumeSlug: NoodleCostumeSlug | null;
  equippedFlairAchievementId: AchievementId | null;
  triedDishIdsByCostume: Partial<Record<NoodleCostumeSlug, string[]>>;
  unlockedSlugs: NoodleCostumeSlug[];
  /** The unlock the celebration modal shows now (the head of pendingUnlockQueue). */
  pendingUnlockSlug: NoodleCostumeSlug | null;
  /** Equips one of Bao's 3D Rive looks (classic, burger, sushi, dumpling, taco). */
  equipBaoLook: (look: BaoLookSlug) => void;
  /** Every unlock still waiting for its celebration, oldest first, so none is lost. */
  pendingUnlockQueue: NoodleCostumeSlug[];
  /** Records a distinct dish try for all matching noodle costumes. Never checks Hungry+. */
  recordDishTry: (dish: DishCostumeMatchInput) => NoodleCostumeSlug[];
  /** Equips an unlocked costume (or null for Classic). Rejects locked costumes. */
  equipCostume: (slug: NoodleCostumeSlug | null) => boolean;
  /** Equips or clears an unlocked Milestone medal flair badge on the Bao stage. */
  equipAchievementFlair: (id: AchievementId | null) => void;
  /** Hydrates wardrobe state from server or historical tries. */
  hydrateWardrobe: (data: MascotWardrobeHydration) => void;
  /** Dismisses the current unlock celebration and moves on to the next one, if any. */
  dismissUnlockModal: () => void;
  /** Resets wardrobe state on sign-out. */
  reset: () => void;
}

const INITIAL_STATE = {
  equippedBaoLook: "classic" as BaoLookSlug,
  equippedCostumeSlug: null as NoodleCostumeSlug | null,
  equippedFlairAchievementId: null as AchievementId | null,
  triedDishIdsByCostume: {} as Partial<Record<NoodleCostumeSlug, string[]>>,
  unlockedSlugs: [] as NoodleCostumeSlug[],
  pendingUnlockSlug: null as NoodleCostumeSlug | null,
  pendingUnlockQueue: [] as NoodleCostumeSlug[],
};

async function syncMascotTryRemote(slug: NoodleCostumeSlug, dishId: string): Promise<void> {
  if (getServiceProvider().mode !== "supabase") return;
  try {
    await getHungryService().mascot?.recordDishTry(slug, dishId);
  } catch (error) {
    reportError(error, { area: "mascot_record_try", slug, dishId });
  }
}

async function syncEquippedCostumeRemote(slug: NoodleCostumeSlug | null): Promise<void> {
  if (getServiceProvider().mode !== "supabase") return;
  try {
    await getHungryService().mascot?.equipCostume(slug);
  } catch (error) {
    reportError(error, { area: "mascot_equip_costume", slug });
  }
}

export const useMascotStore = create<MascotState>()(
  persist(
    (set, get) => ({
      ...INITIAL_STATE,
      equipBaoLook: (look) => {
        if (!isValidBaoLook(look)) return;
        set({ equippedBaoLook: look });
      },
      recordDishTry: (dish) => {
        const current = get();
        const result = recordDistinctDishTry({
          dish,
          triedDishIdsByCostume: current.triedDishIdsByCostume,
          unlockedSlugs: current.unlockedSlugs,
        });
        if (result.matchedSlugs.length === 0) return [];

        // One dish can unlock two costumes at once: queue both so each gets its celebration.
        const queue = [...current.pendingUnlockQueue];
        for (const slug of result.newlyUnlocked) {
          if (!queue.includes(slug)) queue.push(slug);
        }
        set({
          triedDishIdsByCostume: result.nextTriedDishIdsByCostume,
          unlockedSlugs: result.nextUnlockedSlugs,
          pendingUnlockQueue: queue,
          pendingUnlockSlug: queue[0] ?? null,
        });

        for (const slug of result.matchedSlugs) {
          void syncMascotTryRemote(slug, dish.id);
        }

        return result.newlyUnlocked;
      },
      equipCostume: (slug) => {
        if (slug !== null) {
          if (!isValidCostumeSlug(slug)) return false;
          if (!get().unlockedSlugs.includes(slug)) return false;
        }
        set({ equippedCostumeSlug: slug });
        void syncEquippedCostumeRemote(slug);
        return true;
      },
      equipAchievementFlair: (id) => {
        set({ equippedFlairAchievementId: id });
      },
      hydrateWardrobe: (data) => {
        set((state) => {
          const unlocked = Array.from(
            new Set([
              ...state.unlockedSlugs,
              ...(data.unlockedSlugs ?? []).filter(isValidCostumeSlug),
            ]),
          );
          const nextEquipped =
            data.equippedCostumeSlug !== undefined
              ? data.equippedCostumeSlug && unlocked.includes(data.equippedCostumeSlug)
                ? data.equippedCostumeSlug
                : null
              : state.equippedCostumeSlug;

          const mergedTries: Partial<Record<NoodleCostumeSlug, string[]>> = {
            ...state.triedDishIdsByCostume,
          };
          if (data.triedDishIdsByCostume) {
            for (const [slug, ids] of Object.entries(data.triedDishIdsByCostume) as [
              NoodleCostumeSlug,
              string[] | undefined,
            ][]) {
              if (!isValidCostumeSlug(slug) || !ids) continue;
              mergedTries[slug] = Array.from(new Set([...(mergedTries[slug] ?? []), ...ids]));
            }
          }

          return {
            equippedCostumeSlug: nextEquipped,
            triedDishIdsByCostume: mergedTries,
            unlockedSlugs: unlocked,
          };
        });
      },
      dismissUnlockModal: () =>
        set((state) => {
          const rest = state.pendingUnlockQueue.slice(1);
          return { pendingUnlockQueue: rest, pendingUnlockSlug: rest[0] ?? null };
        }),
      reset: () => set({ ...INITIAL_STATE }),
    }),
    {
      name: "hungry-mascot-wardrobe-v1",
      version: 1,
      storage: hungryPersistStorage,
      partialize: (state) => ({
        equippedBaoLook: state.equippedBaoLook,
        equippedCostumeSlug: state.equippedCostumeSlug,
        equippedFlairAchievementId: state.equippedFlairAchievementId,
        triedDishIdsByCostume: state.triedDishIdsByCostume,
        unlockedSlugs: state.unlockedSlugs,
      }),
    },
  ),
);
