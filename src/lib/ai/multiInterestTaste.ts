import type { MealSlot } from "@/features/discover/mealTime";
import { tasteMatchPercent } from "@/lib/ai/tasteEngine";
import type { TasteVector } from "@/types/domain";

export const MAX_TASTE_CLUSTERS = 4;
const CLUSTER_MERGE_L1_THRESHOLD = 1.8;
const CLUSTER_EMA_ALPHA = 0.32;
const SOFTMAX_TAU = 8;
const CLUSTER_RECENCY_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
const TASTE_AXES: (keyof TasteVector)[] = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"];

export interface TasteCluster {
  id: string;
  centroid: TasteVector;
  weight: number;
  sampleCount: number;
  mealSlot?: MealSlot;
  lastUpdatedAt: string;
}

function clampAxis(value: number): number {
  return Math.round(Math.min(10, Math.max(0, Number.isFinite(value) ? value : 5)) * 10) / 10;
}

export function meanAxisDistance(a: TasteVector, b: TasteVector): number {
  let total = 0;
  for (const axis of TASTE_AXES) {
    total += Math.abs((a[axis] ?? 5) - (b[axis] ?? 5));
  }
  return total / TASTE_AXES.length;
}

function blendCentroid(current: TasteVector, incoming: TasteVector, alpha: number): TasteVector {
  return {
    sweet: clampAxis(current.sweet * (1 - alpha) + incoming.sweet * alpha),
    spicy: clampAxis(current.spicy * (1 - alpha) + incoming.spicy * alpha),
    sour: clampAxis(current.sour * (1 - alpha) + incoming.sour * alpha),
    salty: clampAxis(current.salty * (1 - alpha) + incoming.salty * alpha),
    rich: clampAxis(current.rich * (1 - alpha) + incoming.rich * alpha),
    aromatic: clampAxis(current.aromatic * (1 - alpha) + incoming.aromatic * alpha),
  };
}

function recencyScore(cluster: TasteCluster, nowMs: number): number {
  const updatedMs = Date.parse(cluster.lastUpdatedAt);
  const ageMs = Number.isFinite(updatedMs) ? Math.max(0, nowMs - updatedMs) : 0;
  const decay = Math.pow(0.5, ageMs / CLUSTER_RECENCY_HALF_LIFE_MS);
  return cluster.weight * decay;
}

/**
 * Online bounded greedy medoid clustering (Pinterest PinnerSage pattern).
 * Keeps up to 4 distinct taste centroids so opposing cravings (e.g. spicy Mala +
 * clear Fish Soup + sweet Chendol) remain sharp instead of collapsing into one neutral average.
 */
export function updateTasteClusters(
  existing: readonly TasteCluster[],
  signalVector: TasteVector,
  strength = 1,
  mealSlot?: MealSlot,
  nowIso: string = new Date().toISOString(),
): TasteCluster[] {
  const nowMs = Date.parse(nowIso) || Date.now();
  const safeStrength = Math.min(2, Math.max(0.15, strength));
  const list = existing.map((c) => ({ ...c, centroid: { ...c.centroid } }));

  let nearestIdx = -1;
  let nearestDist = Infinity;
  for (let i = 0; i < list.length; i += 1) {
    const dist = meanAxisDistance(list[i].centroid, signalVector);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearestIdx = i;
    }
  }

  if (nearestIdx >= 0 && nearestDist <= CLUSTER_MERGE_L1_THRESHOLD) {
    const target = list[nearestIdx];
    const alpha = Math.min(0.45, CLUSTER_EMA_ALPHA * safeStrength);
    list[nearestIdx] = {
      ...target,
      centroid: blendCentroid(target.centroid, signalVector, alpha),
      weight: Math.min(20, Math.round((target.weight + safeStrength) * 100) / 100),
      sampleCount: target.sampleCount + 1,
      mealSlot: mealSlot ?? target.mealSlot,
      lastUpdatedAt: nowIso,
    };
    return list;
  }

  const newCluster: TasteCluster = {
    id: `tc-${list.length + 1}-${nowMs.toString(36)}`,
    centroid: {
      sweet: clampAxis(signalVector.sweet),
      spicy: clampAxis(signalVector.spicy),
      sour: clampAxis(signalVector.sour),
      salty: clampAxis(signalVector.salty),
      rich: clampAxis(signalVector.rich),
      aromatic: clampAxis(signalVector.aromatic),
    },
    weight: Math.round(safeStrength * 100) / 100,
    sampleCount: 1,
    mealSlot,
    lastUpdatedAt: nowIso,
  };

  if (list.length < MAX_TASTE_CLUSTERS) {
    return [...list, newCluster];
  }

  // Evict the lowest recency-weighted cluster when full.
  let evictIdx = 0;
  let lowestScore = Infinity;
  for (let i = 0; i < list.length; i += 1) {
    const score = recencyScore(list[i], nowMs);
    if (score < lowestScore) {
      lowestScore = score;
      evictIdx = i;
    }
  }
  list[evictIdx] = newCluster;
  return list;
}

/**
 * Computes 0..100 taste fit across the user's base onboarding palate + multi-interest
 * clusters using temperature-scaled soft-max, with a hard negative-axis guardrail when
 * the user explicitly avoids spice.
 */
export function multiInterestTasteMatch(params: {
  baseVector: TasteVector;
  clusters?: readonly TasteCluster[];
  mealSlot?: MealSlot;
  dishVector: TasteVector;
  nowMs?: number;
}): number {
  const { baseVector, clusters, mealSlot, dishVector, nowMs = Date.now() } = params;
  const activeClusters = clusters ?? [];

  if (activeClusters.length === 0) {
    return tasteMatchPercent(baseVector, dishVector);
  }

  const candidates: { score: number; prior: number }[] = [
    {
      score: tasteMatchPercent(baseVector, dishVector),
      prior: 1.0,
    },
  ];

  for (const cluster of activeClusters) {
    let score = tasteMatchPercent(cluster.centroid, dishVector);
    if (mealSlot && cluster.mealSlot === mealSlot) {
      score = Math.min(100, score + 3);
    }
    const prior = Math.max(0.25, Math.min(2.5, recencyScore(cluster, nowMs)));
    candidates.push({ score, prior });
  }

  // Temperature-scaled soft-max: rewards dishes that strongly match ANY genuine user cluster.
  const maxScore = Math.max(...candidates.map((c) => c.score));
  let weightedSum = 0;
  let weightTotal = 0;
  for (const candidate of candidates) {
    const w = candidate.prior * Math.exp((candidate.score - maxScore) / SOFTMAX_TAU);
    weightedSum += w * candidate.score;
    weightTotal += w;
  }

  let result = weightTotal > 0 ? weightedSum / weightTotal : maxScore;

  // Guardrail: if user's base palate strongly avoids spice and no cluster is spicy, penalize fiery dishes.
  const hasSpicyCluster = activeClusters.some((c) => c.centroid.spicy >= 5.5);
  if (baseVector.spicy <= 1.5 && !hasSpicyCluster && dishVector.spicy >= 6) {
    result = Math.max(0, result - (dishVector.spicy - 5) * 6);
  }

  return Math.round(Math.min(100, Math.max(0, result)) * 10) / 10;
}
