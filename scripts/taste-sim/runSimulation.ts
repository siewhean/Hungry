/**
 * 1,000-User Taste Engine Benchmark (v2.2)
 *
 * Modes:
 *   1. Default (synthetic balanced catalog):
 *      TSX_TSCONFIG_PATH=tsconfig.json npx tsx scripts/taste-sim/runSimulation.ts --json
 *      Compares Baseline v1 vs Adaptive v2.1 (tapered) vs Adaptive v2.2 (locked v2.0 defaults)
 *      across 30Q and 50Q sessions with unseen holdout AUC, P@10, and Brier score.
 *
 *   2. Real Curated Live Deck dry-run (`--live-deck`):
 *      TSX_TSCONFIG_PATH=tsconfig.json npx tsx scripts/taste-sim/runSimulation.ts --live-deck --json
 *      Benchmarks Baseline v1 vs Adaptive v2.2 directly on Hungry's curated real-photo deck
 *      (`src/lib/ai/liveEvalDeck.generated.json`, split 75% interactive / 25% unseen holdout)
 *      across 1,000 personas (30Q) to validate real-world tags & taste vectors before human pilot.
 */

import fs from "node:fs";
import path from "node:path";

import type { DishSummary, TasteVector } from "@/types/domain";
import { filterSafeDishes } from "../../src/lib/ai/dietaryGate";
import {
  blendedMatchScore,
  buildTagAffinity,
  processExplicitFeedback,
  tagMatchScore,
} from "../../src/lib/ai/tasteEngine";
import {
  createInitialAdaptiveState,
  DEFAULT_ADAPTIVE_CONFIG,
  rankHoldoutDishes,
  selectNextAdaptiveDish,
  updateAdaptiveState,
  V2_1_TAPERED_CONFIG,
  type AdaptiveEngineConfig,
  type SparseFeatureVector,
} from "../../src/lib/ai/adaptiveTasteEngine";
import { getLiveEvalDeck } from "../../src/lib/ai/liveEvalDeck";
import { getDefaultBlindControlSlots } from "../../src/lib/ai/tasteEvalSession";
import { buildCatalogWithHoldout, type SimDish } from "./catalog";
import {
  createSeededRng,
  generateSimulatedPersonas,
  simulatePersonaResponse,
  type PersonaArchetype,
  type SimulatedPersona,
} from "./personas";

const NUM_USERS = 1000;
const ARCHETYPES: PersonaArchetype[] = [
  "hawker_wok_hei",
  "spice_mala_hunter",
  "halal_diner",
  "clean_comfort",
  "cafe_jp_kr",
  "picky_eater",
  "dietary_edge",
  "omnivore",
];

interface EngineMetrics {
  name: string;
  totalQuestions: number;
  blockLikes: number[];
  blockTotals: number[];
  latePersonalizedLikes: number;
  latePersonalizedTotal: number;
  blindControlLikes: number;
  blindControlTotal: number;
  dietaryViolations: number;
  totalLateUniqueTypes: number;
  convergedUsers: number;
  holdoutAucSum: number;
  holdoutAucCount: number;
  holdoutP10Sum: number;
  holdoutP10Count: number;
  holdoutBrierSum: number;
  holdoutBrierCount: number;
  byArchetype: Record<
    PersonaArchetype,
    {
      lateLikes: number;
      lateTotal: number;
      holdoutAucSum: number;
      holdoutAucCount: number;
      holdoutP10Sum: number;
      userCount: number;
    }
  >;
}

function createEmptyMetrics(name: string, totalQuestions: number): EngineMetrics {
  const byArchetype = {} as EngineMetrics["byArchetype"];
  for (const arch of ARCHETYPES) {
    byArchetype[arch] = {
      lateLikes: 0,
      lateTotal: 0,
      holdoutAucSum: 0,
      holdoutAucCount: 0,
      holdoutP10Sum: 0,
      userCount: 0,
    };
  }
  return {
    name,
    totalQuestions,
    blockLikes: [0, 0, 0, 0, 0],
    blockTotals: [0, 0, 0, 0, 0],
    latePersonalizedLikes: 0,
    latePersonalizedTotal: 0,
    blindControlLikes: 0,
    blindControlTotal: 0,
    dietaryViolations: 0,
    totalLateUniqueTypes: 0,
    convergedUsers: 0,
    holdoutAucSum: 0,
    holdoutAucCount: 0,
    holdoutP10Sum: 0,
    holdoutP10Count: 0,
    holdoutBrierSum: 0,
    holdoutBrierCount: 0,
    byArchetype,
  };
}

function inferSimIngredients(dish: DishSummary): string[] {
  const text = `${dish.name} ${dish.tasteTags.join(" ")}`.toLowerCase();
  const ing: string[] = [];
  if (/\b(pork|bacon|ham|lard|char\s*siew|bak\s*kut|bak\s*chor|tonkotsu)\b/.test(text)) ing.push("pork");
  if (/\b(beef|wagyu|steak|brisket|rendang)\b/.test(text)) ing.push("beef");
  if (/\b(prawn|shrimp|crab|lobster|oyster|cockle|clam|mussel|scallop|sotong|squid|shellfish)\b/.test(text)) ing.push("shellfish");
  if (/\b(durian)\b/.test(text)) ing.push("durian");
  if (/\b(liver|intestine|tripe|offal|kway\s*chap|organ)\b/.test(text)) ing.push("offal");
  if (/\b(sashimi|raw\s+salmon|raw\s+fish|tartare)\b/.test(text)) ing.push("raw_fish");
  if (/\b(coriander|cilantro)\b/.test(text)) ing.push("coriander");
  return ing;
}

function computeRocAuc(items: { score: number; label: number }[]): number | null {
  const pos = items.filter((x) => x.label === 1);
  const neg = items.filter((x) => x.label === 0);
  if (pos.length === 0 || neg.length === 0) return null;

  let wins = 0;
  for (const p of pos) {
    for (const n of neg) {
      if (p.score > n.score) wins += 1;
      else if (p.score === n.score) wins += 0.5;
    }
  }
  return wins / (pos.length * neg.length);
}

function groundTruthHoldoutLabel(persona: SimulatedPersona, dish: SimDish): {
  label: number;
  trueProb: number;
} {
  const { trueLikeProb } = simulatePersonaResponse(persona, dish, [], () => 0.5);
  return { label: trueLikeProb >= 0.5 ? 1 : 0, trueProb: trueLikeProb };
}

function recordHoldoutEvaluation(
  metrics: EngineMetrics,
  persona: SimulatedPersona,
  scoredHoldout: { dish: SimDish; predictedProb: number }[],
) {
  if (scoredHoldout.length === 0) return;

  const evalRows = scoredHoldout.map((item) => {
    const gt = groundTruthHoldoutLabel(persona, item.dish);
    return { score: item.predictedProb, label: gt.label };
  });

  const topK = evalRows.slice(0, Math.min(10, evalRows.length));
  const p10 = topK.reduce((s, r) => s + r.label, 0) / topK.length;
  metrics.holdoutP10Sum += p10;
  metrics.holdoutP10Count += 1;
  metrics.byArchetype[persona.archetype].holdoutP10Sum += p10;
  metrics.byArchetype[persona.archetype].userCount += 1;

  for (const r of evalRows) {
    metrics.holdoutBrierSum += (r.score - r.label) ** 2;
    metrics.holdoutBrierCount += 1;
  }

  const auc = computeRocAuc(evalRows);
  if (auc !== null) {
    metrics.holdoutAucSum += auc;
    metrics.holdoutAucCount += 1;
    metrics.byArchetype[persona.archetype].holdoutAucSum += auc;
    metrics.byArchetype[persona.archetype].holdoutAucCount += 1;
  }
}

function recordQuestionStats(
  metrics: EngineMetrics,
  persona: SimulatedPersona,
  q: number,
  totalQuestions: number,
  isControl: boolean,
  liked: number,
  dish: SimDish,
  lateTypes: Set<string>,
  rollingLikes: number[],
) {
  if (isControl) {
    metrics.blindControlLikes += liked;
    metrics.blindControlTotal += 1;
    return;
  }

  const blockSize = Math.max(1, Math.floor(totalQuestions / 5));
  const block = Math.min(4, Math.floor((q - 1) / blockSize));
  metrics.blockLikes[block] += liked;
  metrics.blockTotals[block] += 1;

  rollingLikes.push(liked);
  if (rollingLikes.length > 5) rollingLikes.shift();

  const lateStart = totalQuestions - Math.round(totalQuestions * 0.2) + 1;
  if (q >= lateStart) {
    metrics.latePersonalizedLikes += liked;
    metrics.latePersonalizedTotal += 1;
    metrics.byArchetype[persona.archetype].lateLikes += liked;
    metrics.byArchetype[persona.archetype].lateTotal += 1;
    if (dish.foodTypeTag) lateTypes.add(dish.foodTypeTag);
  }
}

function runBaselineV1(
  persona: SimulatedPersona,
  interactivePool: SimDish[],
  holdoutPool: SimDish[],
  totalQuestions: number,
  metrics: EngineMetrics,
  seed: number,
) {
  const rng = createSeededRng(seed);
  const blindSlots = new Set(getDefaultBlindControlSlots(totalQuestions));
  let userVec: TasteVector = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
  const seen = new Set<string>();
  const likedDishes: SimDish[] = [];
  const recentTypes: string[] = [];
  const lateTypes = new Set<string>();
  const rollingLikes: number[] = [];
  let converged = false;

  for (let q = 1; q <= totalQuestions; q += 1) {
    const safePool = filterSafeDishes(interactivePool, persona.dietaryFlags).filter(
      (d) => !seen.has(d.id),
    );
    if (safePool.length === 0) break;

    const isControl = blindSlots.has(q);
    let chosen: SimDish;
    if (isControl || q <= 5) {
      chosen = safePool[Math.floor(rng() * safePool.length)];
    } else {
      const affinity = buildTagAffinity(likedDishes);
      chosen = safePool
        .map((d) => ({
          d,
          s:
            0.8 * blendedMatchScore(userVec, d.tasteVector) +
            0.2 * (affinity.size > 0 ? tagMatchScore(d, affinity) : 0),
        }))
        .sort((a, b) => b.s - a.s)[0].d;
    }

    seen.add(chosen.id);
    const { action, violatedDiet } = simulatePersonaResponse(persona, chosen, recentTypes, rng);
    recentTypes.push(chosen.foodTypeTag ?? "");
    if (recentTypes.length > 5) recentTypes.shift();
    if (violatedDiet) metrics.dietaryViolations += 1;

    const liked = action === "like" || action === "love" ? 1 : 0;
    recordQuestionStats(
      metrics,
      persona,
      q,
      totalQuestions,
      isControl,
      liked,
      chosen,
      lateTypes,
      rollingLikes,
    );
    if (!converged && q <= 30 && rollingLikes.length === 5 && sum(rollingLikes) >= 4) {
      converged = true;
    }

    if (action === "like" || action === "love") {
      likedDishes.push(chosen);
      userVec = processExplicitFeedback(userVec, {
        type: action === "love" ? "rating_5_star" : "dish_like",
        dishVector: chosen.tasteVector,
      });
    } else if (action === "dislike") {
      userVec = processExplicitFeedback(userVec, {
        type: "dismissed",
        dishVector: chosen.tasteVector,
      });
    }
  }

  metrics.totalLateUniqueTypes += lateTypes.size;
  if (converged) metrics.convergedUsers += 1;

  const safeHoldout = filterSafeDishes(holdoutPool, persona.dietaryFlags);
  const affinity = buildTagAffinity(likedDishes);
  const scoredHoldout = safeHoldout
    .map((dish) => ({
      dish,
      predictedProb:
        0.8 * blendedMatchScore(userVec, dish.tasteVector) +
        0.2 * (affinity.size > 0 ? tagMatchScore(dish, affinity) : 0),
    }))
    .sort((a, b) => b.predictedProb - a.predictedProb);
  recordHoldoutEvaluation(metrics, persona, scoredHoldout);
}

function runAdaptiveEngine(
  persona: SimulatedPersona,
  interactivePool: SimDish[],
  holdoutPool: SimDish[],
  totalQuestions: number,
  baseConfig: AdaptiveEngineConfig,
  featureCache: Map<string, SparseFeatureVector>,
  metrics: EngineMetrics,
  seed: number,
) {
  const rng = createSeededRng(seed);
  const config: AdaptiveEngineConfig = { ...baseConfig, totalQuestions };
  const blindSlots = new Set(getDefaultBlindControlSlots(totalQuestions));
  let state = createInitialAdaptiveState(undefined, config);
  const recentTypes: string[] = [];
  const lateTypes = new Set<string>();
  const rollingLikes: number[] = [];
  let converged = false;

  for (let q = 1; q <= totalQuestions; q += 1) {
    const isControl = blindSlots.has(q);
    const selection = selectNextAdaptiveDish(interactivePool, state, persona.dietaryFlags, q, {
      config,
      forceBlindControl: isControl,
      rng,
      featureCache,
    });
    if (!selection) break;

    const chosen = selection.dish as SimDish;
    const { action, violatedDiet } = simulatePersonaResponse(persona, chosen, recentTypes, rng);
    recentTypes.push(chosen.foodTypeTag ?? "");
    if (recentTypes.length > 5) recentTypes.shift();
    if (violatedDiet) metrics.dietaryViolations += 1;

    const liked = action === "like" || action === "love" ? 1 : 0;
    recordQuestionStats(
      metrics,
      persona,
      q,
      totalQuestions,
      isControl,
      liked,
      chosen,
      lateTypes,
      rollingLikes,
    );
    if (!converged && q <= 30 && rollingLikes.length === 5 && sum(rollingLikes) >= 4) {
      converged = true;
    }

    state = updateAdaptiveState(
      state,
      chosen,
      action,
      { questionIndex: q, phase: selection.phase },
      config,
    );
  }

  metrics.totalLateUniqueTypes += lateTypes.size;
  if (converged) metrics.convergedUsers += 1;

  const holdoutRanked = rankHoldoutDishes(
    holdoutPool,
    state,
    persona.dietaryFlags,
    config,
    featureCache,
  );
  recordHoldoutEvaluation(metrics, persona, holdoutRanked);
}

function sum(nums: number[]): number {
  return nums.reduce((a, b) => a + b, 0);
}

function ratioPct(num: number, den: number): number {
  return den === 0 ? 0 : (num / den) * 100;
}

function printScenarioReport(
  title: string,
  totalQuestions: number,
  v1: EngineMetrics,
  v21: EngineMetrics,
  v22: EngineMetrics,
) {
  const blockSize = Math.floor(totalQuestions / 5);
  const lateLabel = `Q${totalQuestions - Math.round(totalQuestions * 0.2) + 1}-Q${totalQuestions}`;

  console.log(`\n════════════════════════════════════════════════════════════════════════════`);
  console.log(`  ${title} (${totalQuestions}Q · ${NUM_USERS} Personas)`);
  console.log(`════════════════════════════════════════════════════════════════════════════`);
  console.log(`  Block     | Baseline v1 | Adaptive v2.1 | Adaptive v2.2 | v2.2 vs v1 | v2.2 vs v2.1`);
  console.log(`  ----------+-------------+---------------+---------------+------------+-------------`);
  for (let b = 0; b < 5; b += 1) {
    const start = b * blockSize + 1;
    const end = b === 4 ? totalQuestions : (b + 1) * blockSize;
    const label = `Q${String(start).padStart(2, "0")}-Q${String(end).padStart(2, "0")}`;
    const p1 = ratioPct(v1.blockLikes[b], v1.blockTotals[b]);
    const p21 = ratioPct(v21.blockLikes[b], v21.blockTotals[b]);
    const p22 = ratioPct(v22.blockLikes[b], v22.blockTotals[b]);
    const d1 = p22 - p1;
    const d21 = p22 - p21;
    console.log(
      `  ${label}   | ${p1.toFixed(1).padStart(10)}% | ${p21.toFixed(1).padStart(12)}% | ${p22
        .toFixed(1)
        .padStart(12)}% | ${(d1 >= 0 ? "+" : "") + d1.toFixed(1).padStart(6)} pp | ${
        (d21 >= 0 ? "+" : "") + d21.toFixed(1).padStart(6)
      } pp`,
    );
  }

  const fmt = (m: EngineMetrics) => ({
    late: ratioPct(m.latePersonalizedLikes, m.latePersonalizedTotal),
    ctrl: ratioPct(m.blindControlLikes, m.blindControlTotal),
    lift:
      ratioPct(m.latePersonalizedLikes, m.latePersonalizedTotal) -
      ratioPct(m.blindControlLikes, m.blindControlTotal),
    types: m.totalLateUniqueTypes / NUM_USERS,
    auc: m.holdoutAucCount > 0 ? m.holdoutAucSum / m.holdoutAucCount : 0,
    p10: m.holdoutP10Count > 0 ? (m.holdoutP10Sum / m.holdoutP10Count) * 100 : 0,
    brier: m.holdoutBrierCount > 0 ? m.holdoutBrierSum / m.holdoutBrierCount : 0,
  });

  const s1 = fmt(v1);
  const s21 = fmt(v21);
  const s22 = fmt(v22);

  console.log(`\n  Core & Unseen Holdout Metrics (${lateLabel}):`);
  console.log(`  Metric                     | Baseline v1 | Adaptive v2.1 | Adaptive v2.2`);
  console.log(`  ---------------------------+-------------+---------------+--------------`);
  console.log(
    `  Late Hit Rate (${lateLabel})   | ${s1.late.toFixed(1).padStart(10)}% | ${s21.late
      .toFixed(1)
      .padStart(12)}% | ${s22.late.toFixed(1).padStart(11)}%`,
  );
  console.log(
    `  Blind Control Hit Rate     | ${s1.ctrl.toFixed(1).padStart(10)}% | ${s21.ctrl
      .toFixed(1)
      .padStart(12)}% | ${s22.ctrl.toFixed(1).padStart(11)}%`,
  );
  console.log(
    `  Personalization Lift (dHR) | +${s1.lift.toFixed(1).padStart(8)}pp | +${s21.lift
      .toFixed(1)
      .padStart(10)}pp | +${s22.lift.toFixed(1).padStart(9)}pp`,
  );
  console.log(
    `  Holdout ROC-AUC (unseen)   | ${s1.auc.toFixed(4).padStart(11)} | ${s21.auc
      .toFixed(4)
      .padStart(13)} | ${s22.auc.toFixed(4).padStart(12)}`,
  );
  console.log(
    `  Holdout Precision@10       | ${s1.p10.toFixed(1).padStart(10)}% | ${s21.p10
      .toFixed(1)
      .padStart(12)}% | ${s22.p10.toFixed(1).padStart(11)}%`,
  );
  console.log(
    `  Holdout Brier (lower=best) | ${s1.brier.toFixed(4).padStart(11)} | ${s21.brier
      .toFixed(4)
      .padStart(13)} | ${s22.brier.toFixed(4).padStart(12)}`,
  );
  console.log(
    `  Late Unique Food Types     | ${s1.types.toFixed(2).padStart(11)} | ${s21.types
      .toFixed(2)
      .padStart(13)} | ${s22.types.toFixed(2).padStart(12)}`,
  );
  console.log(
    `  Dietary Violations         | ${String(v1.dietaryViolations).padStart(11)} | ${String(
      v21.dietaryViolations,
    ).padStart(13)} | ${String(v22.dietaryViolations).padStart(12)}`,
  );

  console.log(`\n  By Archetype — Late Hit Rate (${lateLabel}) & Unseen Holdout P@10:`);
  console.log(`  Archetype            | v1 Late | v2.1 Late | v2.2 Late | v2.2 P@10 | v2.2 AUC`);
  console.log(`  ---------------------+---------+-----------+-----------+-----------+---------`);
  for (const arch of ARCHETYPES) {
    const a1 = ratioPct(v1.byArchetype[arch].lateLikes, v1.byArchetype[arch].lateTotal);
    const a21 = ratioPct(v21.byArchetype[arch].lateLikes, v21.byArchetype[arch].lateTotal);
    const a22 = ratioPct(v22.byArchetype[arch].lateLikes, v22.byArchetype[arch].lateTotal);
    const p10 =
      (v22.byArchetype[arch].holdoutP10Sum / Math.max(1, v22.byArchetype[arch].userCount)) * 100;
    const auc =
      v22.byArchetype[arch].holdoutAucCount > 0
        ? v22.byArchetype[arch].holdoutAucSum / v22.byArchetype[arch].holdoutAucCount
        : 0;
    console.log(
      `  ${arch.padEnd(20)} | ${a1.toFixed(1).padStart(6)}% | ${a21.toFixed(1).padStart(8)}% | ${a22
        .toFixed(1)
        .padStart(8)}% | ${p10.toFixed(1).padStart(8)}% | ${auc.toFixed(3).padStart(8)}`,
    );
  }
}

function runScenario(
  title: string,
  totalQuestions: number,
  personas: SimulatedPersona[],
  interactivePool: SimDish[],
  holdoutPool: SimDish[],
) {
  const v1 = createEmptyMetrics("Baseline v1", totalQuestions);
  const v21 = createEmptyMetrics("Adaptive v2.1", totalQuestions);
  const v22 = createEmptyMetrics("Adaptive v2.2", totalQuestions);
  const cache21 = new Map<string, SparseFeatureVector>();
  const cache22 = new Map<string, SparseFeatureVector>();

  personas.forEach((persona, idx) => {
    const userSeed = 100000 + idx * 37 + totalQuestions * 13;
    runBaselineV1(persona, interactivePool, holdoutPool, totalQuestions, v1, userSeed);
    runAdaptiveEngine(
      persona,
      interactivePool,
      holdoutPool,
      totalQuestions,
      V2_1_TAPERED_CONFIG,
      cache21,
      v21,
      userSeed,
    );
    runAdaptiveEngine(
      persona,
      interactivePool,
      holdoutPool,
      totalQuestions,
      DEFAULT_ADAPTIVE_CONFIG,
      cache22,
      v22,
      userSeed,
    );
  });

  printScenarioReport(title, totalQuestions, v1, v21, v22);
  return { totalQuestions, v1, v21, v22 };
}

function main() {
  const start = Date.now();
  const isLiveDeckMode = process.argv.includes("--live-deck");

  if (isLiveDeckMode) {
    const liveDishes = getLiveEvalDeck();
    if (liveDishes.length < 40) {
      throw new Error(
        `Live eval deck has only ${liveDishes.length} dishes. Run buildLiveEvalDeck.ts first.`,
      );
    }

    // Deterministic 75% interactive / 25% unseen holdout split of Hungry's real deck
    const simLive: SimDish[] = liveDishes.map((d) => ({
      ...d,
      simIngredients: inferSimIngredients(d),
    }));
    const interactivePool = simLive.filter((_, idx) => idx % 4 !== 3);
    const holdoutPool = simLive.filter((_, idx) => idx % 4 === 3);

    // Strip strict dietary flags on live-deck dry run ONLY for archetypes whose flag count < 20
    const rawPersonas = generateSimulatedPersonas(NUM_USERS, interactivePool, 20261120);
    const livePersonas = rawPersonas.map((p) => {
      const safeCount = filterSafeDishes(interactivePool, p.dietaryFlags).length;
      return safeCount >= 25 ? p : { ...p, dietaryFlags: [] };
    });

    const resLive30 = runScenario(
      `REAL CURATED HUNGRY DECK (${interactivePool.length} interactive / ${holdoutPool.length} holdout)`,
      30,
      livePersonas,
      interactivePool,
      holdoutPool,
    );

    const elapsedMs = Date.now() - start;
    console.log(`\nCompleted real-deck 30Q benchmark in ${(elapsedMs / 1000).toFixed(2)}s.\n`);

    if (process.argv.includes("--json")) {
      const outPath = path.join(process.cwd(), "scripts", "taste-sim", "benchmark-live-deck-v2.2.json");
      fs.writeFileSync(
        outPath,
        JSON.stringify({ generatedAt: new Date().toISOString(), elapsedMs, resLive30 }, null, 2),
      );
      console.log(`Wrote JSON report to ${outPath}`);
    }
    return;
  }

  const { interactivePool, holdoutPool } = buildCatalogWithHoldout();
  const personas = generateSimulatedPersonas(NUM_USERS, interactivePool, 20261120);

  const res30 = runScenario("SYNTHETIC BALANCED CATALOG", 30, personas, interactivePool, holdoutPool);
  const res50 = runScenario("SYNTHETIC BALANCED CATALOG", 50, personas, interactivePool, holdoutPool);

  const elapsedMs = Date.now() - start;
  console.log(`\nCompleted 30Q + 50Q 3-engine benchmark in ${(elapsedMs / 1000).toFixed(2)}s.\n`);

  if (process.argv.includes("--json")) {
    const outPath = path.join(process.cwd(), "scripts", "taste-sim", "benchmark-report-v2.2.json");
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        { generatedAt: new Date().toISOString(), elapsedMs, res30, res50 },
        null,
        2,
      ),
    );
    console.log(`Wrote JSON benchmark report to ${outPath}`);
  }
}

main();
