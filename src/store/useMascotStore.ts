import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  isValidCostumeSlug,
  recordDistinctDishTry,
  type DishCostumeMatchInput,
} from "@/features/mascot/costumeUnlocks";
import type { NoodleCostumeSlug } from "@/features/paywall/munchyCostumeMeta";
import { reportError } from "@/lib/monitoring/reportError";
import { getServiceProvider } from "@/lib/services/serviceProvider";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/services/supabase/client";
import { hungryPersistStorage } from "./persistStorage";

export interface MascotWardrobeHydration {
  equippedCostumeSlug?: NoodleCostumeSlug | null;
  triedDishIdsByCostume?: Partial<Record<NoodleCostumeSlug, string[]>>;
  unlockedSlugs?: NoodleCostumeSlug[];
}

export interface MascotState {
  equippedCostumeSlug: NoodleCostumeSlug | null;
  triedDishIdsByCostume: Partial<Record<NoodleCostumeSlug, string[]>>;
  unlockedSlugs: NoodleCostumeSlug[];
  /** The unlock the celebration modal shows now (the head of pendingUnlockQueue). */
  pendingUnlockSlug: NoodleCostumeSlug | null;
  /** Every unlock still waiting for its celebration, oldest first, so none is lost. */
  pendingUnlockQueue: NoodleCostumeSlug[];
  /** Records a distinct dish try for all matching noodle costumes. Never checks Hungry+. */
  recordDishTry: (dish: DishCostumeMatchInput) => NoodleCostumeSlug[];
  /** Equips an unlocked costume (or null for Classic). Rejects locked costumes. */
  equipCostume: (slug: NoodleCostumeSlug | null) => boolean;
  /** Hydrates wardrobe state from server or historical tries. */
  hydrateWardrobe: (data: MascotWardrobeHydration) => void;
  /** Dismisses the current unlock celebration and moves on to the next one, if any. */
  dismissUnlockModal: () => void;
  /** Resets wardrobe state on sign-out. */
  reset: () => void;
}

const INITIAL_STATE = {
  equippedCostumeSlug: null as NoodleCostumeSlug | null,
  triedDishIdsByCostume: {} as Partial<Record<NoodleCostumeSlug, string[]>>,
  unlockedSlugs: [] as NoodleCostumeSlug[],
  pendingUnlockSlug: null as NoodleCostumeSlug | null,
  pendingUnlockQueue: [] as NoodleCostumeSlug[],
};

async function syncMascotTryRemote(slug: NoodleCostumeSlug, dishId: string): Promise<void> {
  if (getServiceProvider().mode !== "supabase" || !isSupabaseConfigured()) return;
  try {
    const client = getSupabaseClient();
    if (!client) return;
    await client.rpc("record_mascot_dish_try", {
      p_costume_slug: slug,
      p_dish_id: dishId,
    });
  } catch (error) {
    reportError(error, { area: "mascot_record_try", slug, dishId });
  }
}

async function syncEquippedCostumeRemote(slug: NoodleCostumeSlug | null): Promise<void> {
  if (getServiceProvider().mode !== "supabase" || !isSupabaseConfigured()) return;
  try {
    const client = getSupabaseClient();
    if (!client) return;
    await client.rpc("equip_mascot_costume", {
      p_costume_slug: slug,
    });
  } catch (error) {
    reportError(error, { area: "mascot_equip_costume", slug });
  }
}

export const useMascotStore = create<MascotState>()(
  persist(
    (set, get) => ({
      ...INITIAL_STATE,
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
        equippedCostumeSlug: state.equippedCostumeSlug,
        triedDishIdsByCostume: state.triedDishIdsByCostume,
        unlockedSlugs: state.unlockedSlugs,
      }),
    },
  ),
);
