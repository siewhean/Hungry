import { create } from "zustand";
import { persist } from "zustand/middleware";

import { createClientReviewId } from "@/features/review/reviewDraft";
import { reportError } from "@/lib/monitoring/reportError";
import { recordStoreReviewDish } from "@/lib/storeReview/storeReview";
import { getConfiguredDataSource } from "@/lib/services/serviceProvider";
import { applyDishIntent } from "@/lib/services/waveAccountOperations";
import { isRetryableNetworkError } from "@/lib/services/networkPolicy";
import { hungryPersistStorage } from "./persistStorage";
import { useUIStore } from "./useUIStore";

export type DishMutationKind = "save" | "tried";

type Mutation = {
  operationId: string;
  ownerId: string;
  kind: DishMutationKind;
  dishId: string;
  desired: boolean;
  occurredAt: number;
};

type OutboxState = {
  operations: Mutation[];
  enqueue: (ownerId: string, kind: DishMutationKind, dishId: string, desired: boolean) => Mutation;
  acknowledge: (operationId: string) => void;
  clear: () => void;
};

let generation = 0;
let lastOccurredAt = 0;

export const useMutationOutboxStore = create<OutboxState>()(
  persist(
    (set, get) => ({
      operations: [],
      enqueue: (ownerId, kind, dishId, desired) => {
        const sameOwner = get().operations.filter((entry) => entry.ownerId === ownerId);
        const last = Math.max(lastOccurredAt, sameOwner.at(-1)?.occurredAt ?? 0);
        lastOccurredAt = Math.max(Date.now(), last + 1);
        const entry = {
          operationId: createClientReviewId(),
          ownerId,
          kind,
          dishId,
          desired,
          occurredAt: lastOccurredAt,
        };
        set({
          operations: [
            ...sameOwner.filter((row) => row.kind !== kind || row.dishId !== dishId),
            entry,
          ],
        });
        return entry;
      },
      acknowledge: (operationId) =>
        set((state) => ({
          operations: state.operations.filter((entry) => entry.operationId !== operationId),
        })),
      clear: () => {
        generation += 1;
        set({ operations: [] });
      },
    }),
    { name: "hungry-dish-mutation-outbox-v1", storage: hungryPersistStorage },
  ),
);

let running: Promise<void> | undefined;
let rerunOwner: string | undefined;

export function flushMutationOutbox(ownerId: string): Promise<void> {
  if (getConfiguredDataSource() !== "supabase" || useUIStore.getState().isOffline) {
    return Promise.resolve();
  }
  if (running) {
    rerunOwner = ownerId;
    return running;
  }
  const startedIn = generation;
  const run = async () => {
    while (generation === startedIn && !useUIStore.getState().isOffline) {
      const store = useMutationOutboxStore.getState();
      const item = store.operations.find((entry) => entry.ownerId === ownerId);
      if (!item) return;
      try {
        const data = await applyDishIntent({
          p_operation_id: item.operationId,
          p_owner_id: item.ownerId,
          p_kind: item.kind,
          p_dish_id: item.dishId,
          p_desired: item.desired,
          p_client_occurred_at: new Date(item.occurredAt).toISOString(),
        });
        if (generation === startedIn) {
          store.acknowledge(item.operationId);
          if (data === true && item.kind === "save" && item.desired) {
            recordStoreReviewDish(ownerId, item.dishId, () => generation === startedIn);
          }
        }
      } catch (error) {
        if (generation !== startedIn) return;
        reportError(error, { area: "dish_mutation_outbox" });
        const disposition = classifyOutboxSyncError(error);
        if (disposition === "drop") {
          store.acknowledge(item.operationId);
          useUIStore.getState().showToast({
            message: "A saved or tried dish could no longer be synced.",
            tone: "warning",
          });
          continue;
        }
        if (disposition === "retry_warn") {
          useUIStore.getState().showToast({
            message: "Couldn't sync a saved or tried dish. Hungry will try again.",
            tone: "warning",
          });
        }
        return;
      }
    }
  };
  running = run().finally(() => {
    running = undefined;
    const requestedOwner = rerunOwner;
    rerunOwner = undefined;
    if (requestedOwner) void flushMutationOutbox(requestedOwner);
  });
  return running;
}

export function overlayPendingDishMembership(
  ownerId: string,
  kind: DishMutationKind,
  ids: readonly string[],
): string[] {
  const entries = useMutationOutboxStore
    .getState()
    .operations.filter((entry) => entry.ownerId === ownerId && entry.kind === kind);
  if (!entries.length) return [...ids];
  const result = new Set(ids);
  for (const { dishId, desired } of entries) {
    if (desired) result.add(dishId);
    else result.delete(dishId);
  }
  return [...result];
}

/** Classifies outbox sync errors into permanent constraint drops vs. silent/warned retries. */
export function classifyOutboxSyncError(error: unknown): "drop" | "retry_silent" | "retry_warn" {
  const code = (error as { code?: string } | null)?.code;
  if (code === "22023" || code === "23503" || code === "23514" || code === "P0002") {
    return "drop";
  }
  return isRetryableNetworkError(error) ? "retry_silent" : "retry_warn";
}
