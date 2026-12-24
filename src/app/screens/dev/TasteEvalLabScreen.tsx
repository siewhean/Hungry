/**
 * TasteEvalLabScreen (v2.2) — Pilot-Ready Adaptive Taste Evaluation Lab
 *
 * - Loads Hungry's curated real-photo deck (`src/lib/ai/liveEvalDeck.ts`) first,
 *   falling back to `getDataRepository().listPopularNearby()` and then the synthetic catalog.
 * - Defaults to 30 Dishes (~90s completion) using the proven v2.0/v2.2 hyperparameters.
 * - Computes live dietary-safe pool size on the gate screen so testers with strict
 *   dietary filters never hit premature quiz termination.
 * - Consumes Hungry's design tokens strictly via `useHungryTheme()` and renders `TasteRadar`.
 */

import React, { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AccessibleImage } from "@/components/ui";
import { StandardText as Text } from "@/components/ui/AppText";

import { TasteRadar } from "@/components/profile/TasteRadar";
import { getQuizPhase, type SwipeAction } from "@/lib/ai/adaptiveTasteEngine";
import { filterSafeDishes } from "@/lib/ai/dietaryGate";
import { getLiveEvalDeck } from "@/lib/ai/liveEvalDeck";
import { TasteEvalSessionController, type PalateRevealSummary } from "@/lib/ai/tasteEvalSession";
import { persistTasteEvalSession } from "@/lib/ai/tasteEvalStorage";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { useHungryTheme, type HungryTheme } from "@/theme";
import type { DietaryFlag, DishSummary } from "@/types/domain";
import { buildSingaporeSimCatalog } from "../../../../scripts/taste-sim/catalog";
import { reportError } from "@/lib/monitoring/reportError";

interface TasteEvalLabScreenProps {
  /** Optional curated catalog override */
  catalogOverride?: DishSummary[];
  /** Initial question count (default: 30) */
  totalQuestions?: 30 | 50;
}

const MIN_QUIZ_DISHES = 12;

const DIETARY_OPTIONS: { flag: DietaryFlag; label: string }[] = [
  { flag: "halal", label: "Halal only" },
  { flag: "vegetarian", label: "Vegetarian" },
  { flag: "pork_free", label: "No Pork" },
  { flag: "beef_free", label: "No Beef" },
  { flag: "shellfish_free", label: "No Shellfish" },
  { flag: "nut_free", label: "No Nuts" },
];

function resolveCatalog(override?: DishSummary[]): {
  dishes: DishSummary[];
  sourceLabel: string;
} {
  if (override && override.length >= MIN_QUIZ_DISHES) {
    return { dishes: override, sourceLabel: `Custom catalog (${override.length} dishes)` };
  }

  const curatedDeck = getLiveEvalDeck().filter((d) => Boolean(d.imageUrl));
  if (curatedDeck.length >= 30) {
    return {
      dishes: curatedDeck,
      sourceLabel: `Curated Hungry live deck (${curatedDeck.length} real-photo mains)`,
    };
  }

  try {
    const repo = getDataRepository();
    const nearby = repo
      .listPopularNearby()
      .filter((d) => Boolean(d.imageUrl) && !d.imageUrl.includes("cdn.hungry.sg"));
    if (nearby.length >= 30) {
      return { dishes: nearby, sourceLabel: `Live Hungry nearby pool (${nearby.length} dishes)` };
    }
  } catch (error) {
    reportError(error, { context: "TasteEvalLabScreen.resolveCatalog" });
  }

  const sim = buildSingaporeSimCatalog();
  return {
    dishes: sim,
    sourceLabel: `Fallback sim catalog (${sim.length} dishes — run buildLiveEvalDeck.ts for real photos)`,
  };
}

export function TasteEvalLabScreen({
  catalogOverride,
  totalQuestions: initialTotalQuestions = 30,
}: TasteEvalLabScreenProps) {
  const theme = useHungryTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { dishes: catalog, sourceLabel } = useMemo(
    () => resolveCatalog(catalogOverride),
    [catalogOverride],
  );

  const [selectedLength, setSelectedLength] = useState<30 | 50>(initialTotalQuestions);
  const [activeLength, setActiveLength] = useState<number>(initialTotalQuestions);
  const [stage, setStage] = useState<"gate" | "quiz" | "reveal">("gate");
  const [participantLabel, setParticipantLabel] = useState("");
  const [selectedFlags, setSelectedFlags] = useState<DietaryFlag[]>([]);
  const [cravingsText, setCravingsText] = useState("");

  const controllerRef = useRef<TasteEvalSessionController | null>(null);
  const [, setTick] = useState(0);

  const [tailoringRating, setTailoringRating] = useState<number | null>(null);
  const [offTargetIds, setOffTargetIds] = useState<string[]>([]);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "local">("idle");

  // Live safe-pool calculation so dietary filters never crash or prematurely abort
  const safePoolCount = useMemo(
    () => filterSafeDishes(catalog, selectedFlags).length,
    [catalog, selectedFlags],
  );
  const effectiveLength = Math.min(selectedLength, safePoolCount);
  const canStart = safePoolCount >= MIN_QUIZ_DISHES;

  const toggleFlag = (flag: DietaryFlag) => {
    setSelectedFlags((prev) =>
      prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag],
    );
  };

  const startQuiz = () => {
    if (!canStart) return;
    const runLength = Math.min(selectedLength, safePoolCount);
    setActiveLength(runLength);
    controllerRef.current = new TasteEvalSessionController({
      catalog,
      dietaryFlags: selectedFlags,
      totalQuestions: runLength,
    });
    setSaveState("idle");
    setTailoringRating(null);
    setOffTargetIds([]);
    setStage("quiz");
    setTick((n) => n + 1);
  };

  const handleAction = (action: SwipeAction) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.submitAction(action);
    const next = ctrl.getCurrentQuestion();
    if (next.isComplete) {
      setStage("reveal");
    } else {
      setTick((n) => n + 1);
    }
  };

  const reveal: PalateRevealSummary | null = useMemo(() => {
    if (stage !== "reveal" || !controllerRef.current) return null;
    return controllerRef.current.buildPalateReveal();
  }, [stage]);

  const handleSubmitSurvey = async () => {
    if (!controllerRef.current || !reveal || saveState === "saving") return;
    setSaveState("saving");
    const result = await persistTasteEvalSession({
      participantLabel: participantLabel.trim() || "anonymous",
      dietaryFlags: selectedFlags,
      statedCravings: cravingsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      events: controllerRef.current.getEvents(),
      summary: reveal,
      perceivedTailoringScore: tailoringRating,
      offTargetDishIds: offTargetIds,
    });
    setSaveState(result.savedToRemote ? "saved" : "local");
  };

  // ── Stage 1: 15-Second Pre-Quiz Gate ──────────────────────────────────
  if (stage === "gate") {
    return (
      <SafeAreaView style={styles.root}>
        <ScrollView contentContainerStyle={styles.container}>
          <Text style={styles.kicker}>HUNGRY TASTE LAB · v2.2</Text>
          <Text style={styles.title}>
            Can our AI learn your taste buds in {effectiveLength || selectedLength} photos?
          </Text>
          <Text style={styles.subtitle}>
            Rate each dish purely on whether you&apos;d want to eat it. Early dishes explore your
            palate; later dishes should zero in on your exact cravings.
          </Text>

          <Text style={styles.label}>Test length</Text>
          <View style={styles.chipRow}>
            {([30, 50] as const).map((len) => {
              const active = selectedLength === len;
              return (
                <Pressable
                  key={len}
                  onPress={() => setSelectedLength(len)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {len === 30 ? "30 Dishes (~90s · Recommended)" : "50 Dishes (Deep Test)"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Your name or nickname (optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Alex"
            placeholderTextColor={theme.palette.textMuted}
            value={participantLabel}
            onChangeText={setParticipantLabel}
          />

          <Text style={styles.label}>Hard dietary requirements</Text>
          <View style={styles.chipRow}>
            {DIETARY_OPTIONS.map((opt) => {
              const active = selectedFlags.includes(opt.flag);
              return (
                <Pressable
                  key={opt.flag}
                  onPress={() => toggleFlag(opt.flag)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Safe-pool status banner */}
          {!canStart ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>
                Only {safePoolCount} dishes in the current deck match all selected dietary filters
                (minimum {MIN_QUIZ_DISHES} required). Untick a filter or tag more dishes first.
              </Text>
            </View>
          ) : safePoolCount < selectedLength ? (
            <View style={styles.warnBanner}>
              <Text style={styles.warnBannerText}>
                {safePoolCount} matching dishes available for this dietary filter — this run will
                automatically adjust to {effectiveLength} dishes.
              </Text>
            </View>
          ) : (
            <View style={styles.okBanner}>
              <Text style={styles.okBannerText}>
                {safePoolCount} matching dishes ready for your {effectiveLength}-dish test.
              </Text>
            </View>
          )}

          <Text style={styles.label}>
            Blind validation: Name 2 dishes you almost always crave (hidden from the AI)
          </Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Katong Laksa, Tonkotsu Ramen"
            placeholderTextColor={theme.palette.textMuted}
            value={cravingsText}
            onChangeText={setCravingsText}
          />

          <Pressable
            style={[styles.primaryBtn, !canStart && styles.btnDisabled]}
            disabled={!canStart}
            onPress={startQuiz}
          >
            <Text style={styles.primaryBtnText}>
              {canStart ? `Start ${effectiveLength}-Dish Taste Test` : "Not Enough Matching Dishes"}
            </Text>
          </Pressable>

          <Text style={styles.sourceMeta}>{sourceLabel}</Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Stage 2: Adaptive Image Swipe Stage ───────────────────────────────
  if (stage === "quiz" && controllerRef.current) {
    const q = controllerRef.current.getCurrentQuestion();
    const dish = q.selection?.dish;
    if (!dish) return null;

    const progress = (q.questionIndex / q.totalQuestions) * 100;
    const descriptor = [dish.foodTypeTag, ...dish.tasteTags.slice(0, 2)]
      .filter(Boolean)
      .join(" · ");
    const displayPhase = getQuizPhase(q.questionIndex, q.totalQuestions);
    const phaseLabel =
      displayPhase === "explore"
        ? "Exploring"
        : displayPhase === "refine"
          ? "Refining"
          : "Personalised";

    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.quizContainer}>
          <View>
            <View style={styles.progressHeader}>
              <Text style={styles.progressText}>
                Dish {q.questionIndex} of {q.totalQuestions}
              </Text>
              <Text style={styles.phasePill}>{phaseLabel}</Text>
            </View>

            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progress}%` }]} />
            </View>
          </View>

          <View style={styles.card}>
            <AccessibleImage
              source={{ uri: dish.imageUrl }}
              style={styles.cardImage}
              contentFit="cover"
              accessibilityLabel={dish.name}
            />
            <View style={styles.cardBody}>
              <Text style={styles.dishName}>{dish.name}</Text>
              <Text style={styles.dishDescriptor}>{descriptor}</Text>
            </View>
          </View>

          <View style={styles.actionRow}>
            <Pressable
              style={[styles.actionBtn, styles.passBtn]}
              onPress={() => handleAction("dislike")}
            >
              <Text style={styles.actionLabel}>Pass</Text>
            </Pressable>

            <Pressable
              style={[styles.actionBtn, styles.skipBtn]}
              onPress={() => handleAction("skip")}
            >
              <Text style={styles.skipLabel}>Never Tried</Text>
            </Pressable>

            <Pressable
              style={[styles.actionBtn, styles.likeBtn]}
              onPress={() => handleAction("like")}
            >
              <Text style={styles.actionLabel}>Like</Text>
            </Pressable>

            <Pressable
              style={[styles.actionBtn, styles.loveBtn]}
              onPress={() => handleAction("love")}
            >
              <Text style={styles.actionLabel}>Craving</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // ── Stage 3: Palate Reveal & Micro-Survey ─────────────────────────────
  if (!reveal) return null;

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.kicker}>YOUR PALATE REVEAL</Text>
        <Text style={styles.title}>{reveal.personaTitle}</Text>

        <View style={styles.sectionBox}>
          <Text style={styles.sectionTitle}>Your Learned Taste Radar</Text>
          <TasteRadar vector={reveal.learnedTasteVector} />
        </View>

        <View style={styles.sectionBox}>
          <Text style={styles.sectionTitle}>
            How well the AI learned your taste (Q1 → Q{activeLength})
          </Text>
          {reveal.blocks.map((b) => (
            <View key={b.label} style={styles.barRow}>
              <Text style={styles.barLabel}>{b.label}</Text>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${Math.round(b.hitRate * 100)}%` }]} />
              </View>
              <Text style={styles.barValue}>{Math.round(b.hitRate * 100)}%</Text>
            </View>
          ))}
          <Text style={styles.liftNote}>
            Late personalised match: {Math.round(reveal.personalizedLateHitRate * 100)}% vs. hidden
            random control: {Math.round(reveal.blindControlHitRate * 100)}% (
            {reveal.personalizationLift >= 0 ? "+" : ""}
            {Math.round(reveal.personalizationLift * 100)} pp lift)
          </Text>
        </View>

        {(reveal.topLikes.length > 0 || reveal.topDislikes.length > 0) && (
          <View style={styles.sectionBox}>
            <Text style={styles.sectionTitle}>Strongest Signals Learned</Text>
            {reveal.topLikes.length > 0 && (
              <Text style={styles.signalLine}>
                Loves: {reveal.topLikes.map((x) => x.key).join(", ")}
              </Text>
            )}
            {reveal.topDislikes.length > 0 && (
              <Text style={styles.signalLine}>
                Avoids: {reveal.topDislikes.map((x) => x.key).join(", ")}
              </Text>
            )}
          </View>
        )}

        <View style={styles.sectionBox}>
          <Text style={styles.sectionTitle}>Quick validation (helps us tune Hungry)</Text>
          <Text style={styles.subtitle}>
            1. Did the dishes feel noticeably more tailored to you near the end?
          </Text>
          <View style={styles.chipRow}>
            {[1, 2, 3, 4, 5].map((score) => (
              <Pressable
                key={score}
                onPress={() => setTailoringRating(score)}
                style={[styles.chip, tailoringRating === score && styles.chipActive]}
              >
                <Text style={[styles.chipText, tailoringRating === score && styles.chipTextActive]}>
                  {score}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={[styles.subtitle, styles.questionSpacing]}>
            2. Tap any dish from your final stretch that felt totally off:
          </Text>
          <View style={styles.chipRow}>
            {reveal.lateDishes
              .filter((x) => !x.isControl)
              .map(({ dish }) => {
                const flagged = offTargetIds.includes(dish.id);
                return (
                  <Pressable
                    key={dish.id}
                    onPress={() =>
                      setOffTargetIds((prev) =>
                        prev.includes(dish.id)
                          ? prev.filter((id) => id !== dish.id)
                          : [...prev, dish.id],
                      )
                    }
                    style={[styles.chip, flagged && styles.chipDanger]}
                  >
                    <Text style={[styles.chipText, flagged && styles.chipTextActive]}>
                      {dish.name}
                    </Text>
                  </Pressable>
                );
              })}
          </View>

          <Pressable
            style={[
              styles.primaryBtn,
              (saveState === "saved" || saveState === "local") && styles.btnDisabled,
            ]}
            disabled={saveState === "saving" || saveState === "saved" || saveState === "local"}
            onPress={handleSubmitSurvey}
          >
            <Text style={styles.primaryBtnText}>
              {saveState === "saving"
                ? "Saving..."
                : saveState === "saved"
                  ? "Saved to Hungry Lab — Thank You!"
                  : saveState === "local"
                    ? "Completed Locally (Supabase Offline)"
                    : "Save Test Results"}
            </Text>
          </Pressable>

          <Pressable style={styles.secondaryBtn} onPress={() => setStage("gate")}>
            <Text style={styles.secondaryBtnText}>Run Another Test</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default TasteEvalLabScreen;

function createStyles({ palette, radii, spacing, opacity }: HungryTheme) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.bg },
    container: { padding: spacing[5], maxWidth: 560, width: "100%", alignSelf: "center" },
    quizContainer: {
      flex: 1,
      padding: spacing[5],
      maxWidth: 520,
      width: "100%",
      alignSelf: "center",
      justifyContent: "space-between",
    },
    kicker: { fontSize: 12, fontWeight: "700", color: palette.orangeText, letterSpacing: 1 },
    title: {
      fontSize: 26,
      fontWeight: "800",
      color: palette.text,
      marginTop: spacing[1.5],
      marginBottom: spacing[2.5],
    },
    subtitle: {
      fontSize: 14,
      color: palette.textSecondary,
      lineHeight: 20,
      marginBottom: spacing[3],
    },
    questionSpacing: { marginTop: spacing[3] },
    label: {
      fontSize: 14,
      fontWeight: "700",
      color: palette.text,
      marginTop: spacing[3],
      marginBottom: spacing[1.5],
    },
    input: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radii.md,
      padding: spacing[3],
      fontSize: 15,
      color: palette.text,
      backgroundColor: palette.surface,
    },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2], marginTop: spacing[1] },
    chip: {
      paddingHorizontal: spacing[3],
      paddingVertical: spacing[2],
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
    },
    chipActive: { backgroundColor: palette.orangeControl, borderColor: palette.orangeControl },
    chipDanger: { backgroundColor: palette.destructive, borderColor: palette.destructive },
    chipText: { fontSize: 13, fontWeight: "600", color: palette.text },
    chipTextActive: { color: palette.textOnPrimary },
    okBanner: {
      marginTop: spacing[3],
      padding: spacing[3],
      borderRadius: radii.md,
      backgroundColor: palette.successSoft,
    },
    okBannerText: { fontSize: 13, fontWeight: "600", color: palette.successText },
    warnBanner: {
      marginTop: spacing[3],
      padding: spacing[3],
      borderRadius: radii.md,
      backgroundColor: palette.warningSoft,
    },
    warnBannerText: { fontSize: 13, fontWeight: "600", color: palette.warningText },
    errorBanner: {
      marginTop: spacing[3],
      padding: spacing[3],
      borderRadius: radii.md,
      backgroundColor: palette.errorSoft,
    },
    errorBannerText: { fontSize: 13, fontWeight: "600", color: palette.errorText },
    primaryBtn: {
      marginTop: spacing[5],
      backgroundColor: palette.orangeControl,
      paddingVertical: spacing[4],
      borderRadius: radii.md,
      alignItems: "center",
    },
    btnDisabled: { opacity: opacity.disabledSubtle },
    primaryBtnText: { color: palette.textOnPrimary, fontSize: 16, fontWeight: "700" },
    secondaryBtn: {
      marginTop: spacing[2.5],
      paddingVertical: spacing[3],
      borderRadius: radii.md,
      alignItems: "center",
      borderWidth: 1,
      borderColor: palette.border,
    },
    secondaryBtnText: { color: palette.text, fontSize: 14, fontWeight: "600" },
    sourceMeta: {
      marginTop: spacing[3],
      fontSize: 12,
      color: palette.textMuted,
      textAlign: "center",
    },
    progressHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    progressText: { fontSize: 14, fontWeight: "700", color: palette.text },
    phasePill: {
      fontSize: 12,
      fontWeight: "700",
      color: palette.orangeText,
      backgroundColor: palette.orangeLight,
      paddingHorizontal: spacing[2.5],
      paddingVertical: spacing[1],
      borderRadius: radii.md,
    },
    progressTrack: {
      height: spacing[1.5],
      backgroundColor: palette.bgSoft,
      borderRadius: radii.sm,
      overflow: "hidden",
      marginVertical: spacing[2.5],
    },
    progressFill: { height: "100%", backgroundColor: palette.orange },
    card: {
      borderRadius: radii.lg,
      backgroundColor: palette.surface,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: palette.border,
    },
    cardImage: { width: "100%", height: 340, backgroundColor: palette.bgSoft },
    cardBody: { padding: spacing[4] },
    dishName: { fontSize: 22, fontWeight: "800", color: palette.text },
    dishDescriptor: {
      fontSize: 14,
      color: palette.textSecondary,
      marginTop: spacing[1],
      textTransform: "capitalize",
    },
    actionRow: { flexDirection: "row", gap: spacing[2], marginTop: spacing[4] },
    actionBtn: {
      flex: 1,
      paddingVertical: spacing[3],
      borderRadius: radii.md,
      alignItems: "center",
      justifyContent: "center",
    },
    passBtn: { backgroundColor: palette.navy },
    skipBtn: { backgroundColor: palette.bgSoft },
    likeBtn: { backgroundColor: palette.success },
    loveBtn: { backgroundColor: palette.orangeControl },
    actionLabel: { color: palette.textOnPrimary, fontWeight: "700", fontSize: 14 },
    skipLabel: { color: palette.text, fontWeight: "700", fontSize: 12 },
    sectionBox: {
      marginTop: spacing[4],
      padding: spacing[4],
      borderRadius: radii.lg,
      backgroundColor: palette.surfaceRaised,
      borderWidth: 1,
      borderColor: palette.border,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: "800",
      color: palette.text,
      marginBottom: spacing[2.5],
    },
    barRow: { flexDirection: "row", alignItems: "center", marginBottom: spacing[2] },
    barLabel: { width: 70, fontSize: 13, fontWeight: "600", color: palette.textSecondary },
    barTrack: {
      flex: 1,
      height: spacing[2.5],
      backgroundColor: palette.bgSoft,
      borderRadius: radii.sm,
      overflow: "hidden",
      marginHorizontal: spacing[2],
    },
    barFill: { height: "100%", backgroundColor: palette.success },
    barValue: {
      width: 42,
      textAlign: "right",
      fontSize: 13,
      fontWeight: "700",
      color: palette.text,
    },
    liftNote: {
      fontSize: 13,
      color: palette.successText,
      fontWeight: "600",
      marginTop: spacing[2],
    },
    signalLine: {
      fontSize: 14,
      color: palette.text,
      marginBottom: spacing[1],
      textTransform: "capitalize",
    },
  });
}
