import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  pruneAnswers,
  rememberAnswer,
  suggestionKey,
  type RememberedAnswer,
} from "@/features/search/suggestionMemory";
import type { CatalogSuggestion } from "@/lib/services/catalog";
import { hungryPersistStorage } from "./persistStorage";
import { useUIStore } from "./useUIStore";

/** The popular food types shown before anything is typed. */
export const POPULAR_SUGGESTIONS_KEY = "";

interface SuggestionMemoryState {
  answers: Record<string, RememberedAnswer>;
  /** Keeps the server's suggestions for `text` (the popular list when `text` is empty). */
  remember: (text: string, items: readonly CatalogSuggestion[]) => void;
  clear: () => void;
}

/**
 * Search home suggestions already answered, kept on the phone so the next visit shows them
 * at once. The typed texts are kept only while "Allow search history" is on, like recent
 * searches; with it off they live in memory until the app closes.
 */
export const useSuggestionMemoryStore = create<SuggestionMemoryState>()(
  persist(
    (set) => ({
      answers: {},
      remember: (text, items) =>
        set((state) => {
          const now = Date.now();
          const key = suggestionKey(text);
          return {
            answers: pruneAnswers(
              { ...state.answers, [key]: rememberAnswer(key, items, now) },
              now,
            ),
          };
        }),
      clear: () => set({ answers: {} }),
    }),
    {
      name: "hungry-suggestions-v1",
      version: 1,
      storage: hungryPersistStorage,
      // Without search history only the popular list (no typed text) is written to the phone.
      partialize: (state) => ({
        answers: useUIStore.getState().allowSearchHistory
          ? state.answers
          : Object.fromEntries(
              Object.entries(state.answers).filter(([key]) => key === POPULAR_SUGGESTIONS_KEY),
            ),
      }),
    },
  ),
);
