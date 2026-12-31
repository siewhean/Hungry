import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, Switch, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { PeopleSuggestionsSection } from "@/components/social/PeopleSuggestionsSection";
import { peopleLinksEnabled } from "@/components/social/PersonFollowPill";
import { AppText, Button } from "@/components/ui";
import { useReviewDishDetails } from "@/features/profile/useReviewDishDetails";
import {
  CONFIDENCE_WORDS,
  buildTastePalette,
  learnedFromSentence,
  type PaletteFoodType,
} from "@/features/profile/tastePalette";
import { hasTasteSignal } from "@/features/profile/tasteFingerprint";
import { trackAnalyticsEvent } from "@/lib/analytics";
import {
  hasActivePreferenceSignals,
  summarizePreferenceStateV3,
} from "@/lib/ai/preferenceEngineV3";
import * as Haptics from "@/lib/haptics";
import { selectPreferencesOwnedBy, usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "TastePalette">;

/** One taste as a bar out of 10 with the word a diner would use. */
function LevelBar({ label, level, word }: { label: string; level: number; word: string }) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${word}, ${level} out of 10`}
      style={{ gap: spacing[1] }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <AppText variant="bodyBold">{label}</AppText>
        <AppText variant="bodySmall" tone="secondary">
          {word}
        </AppText>
      </View>
      <View style={{ backgroundColor: palette.bgSoft, borderRadius: radii.pill, height: 8 }}>
        <View
          style={{
            backgroundColor: palette.accentText,
            borderRadius: radii.pill,
            height: 8,
            width: `${Math.max(4, Math.min(100, level * 10))}%`,
          }}
        />
      </View>
    </View>
  );
}

function FoodTypeChips({
  rows,
  testID,
  onPress,
}: {
  rows: PaletteFoodType[];
  testID: string;
  onPress?: (row: PaletteFoodType) => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View testID={testID} style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
      {rows.map((row) => (
        <Pressable
          key={row.foodType}
          testID={`${testID}-${row.foodType}`}
          accessibilityRole={onPress ? "button" : "text"}
          accessibilityHint={onPress ? `Searches for ${row.label}` : undefined}
          disabled={!onPress}
          onPress={onPress ? () => onPress(row) : undefined}
          style={({ pressed }) => ({
            backgroundColor: pressed ? palette.bgSoft : palette.surface,
            borderColor: palette.border,
            borderRadius: radii.pill,
            borderWidth: 1,
            justifyContent: "center",
            minHeight: 44,
            paddingHorizontal: spacing[3],
          })}
        >
          <AppText variant="bodySmall">{row.label}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * The Taste Palette: what Hungry has learned about your taste, how sure it is, what changed it
 * lately and what to try next. Everything comes from the phone; dish names for "What shaped
 * it" arrive in one batched read.
 */
export function TastePaletteScreen({ navigation }: Props) {
  const { componentRadii, palette: colors, radii, spacing } = useHungryTheme();
  const vector = useProfileStore((state) => state.profile.tasteVector);
  const setTasteVector = useProfileStore((state) => state.setTasteVector);
  const [undoVector, setUndoVector] = useState<typeof vector | null>(null);
  const events = useProfileStore((state) => state.tasteInteractionEvents);
  const foodHistory = useProfileStore((state) => state.foodHistory);
  const profileId = useProfileStore((state) => state.profile.id);
  const prefStateV3 = usePreferenceV3Store(selectPreferencesOwnedBy(profileId));
  const learningEnabled = usePreferenceV3Store(
    (state) => state.learningEnabledByOwner[profileId ?? "guest"] ?? state.learningEnabled,
  );
  const setLearningEnabled = usePreferenceV3Store((state) => state.setLearningEnabled);
  const undoLastFeedback = usePreferenceV3Store((state) => state.undoLastFeedback);
  const clearRecommendationHistory = usePreferenceV3Store(
    (state) => state.clearRecommendationHistory,
  );
  const clearDishDislike = usePreferenceV3Store((state) => state.clearDishDislike);
  const removeAvoidToken = usePreferenceV3Store((state) => state.removeAvoidToken);
  const removeAvoidFamily = usePreferenceV3Store((state) => state.removeAvoidFamily);
  const removeAxisLimit = usePreferenceV3Store((state) => state.removeAxisLimit);
  const v3Summary = useMemo(() => summarizePreferenceStateV3(prefStateV3), [prefStateV3]);
  const hasV3Signals = useMemo(() => hasActivePreferenceSignals(prefStateV3), [prefStateV3]);

  const tastePalette = useMemo(
    () => buildTastePalette({ vector, events, foodHistory }),
    [events, foodHistory, vector],
  );
  const hasPalate = hasTasteSignal(vector) || hasV3Signals;
  const { infoFor } = useReviewDishDetails(tastePalette.shapedBy);

  const tracked = useRef(false);
  useEffect(() => {
    if (tracked.current) return;
    tracked.current = true;
    trackAnalyticsEvent("taste_palette_viewed", {
      confidence: tastePalette.confidence,
      signal_count: tastePalette.signalCount,
    });
  }, [tastePalette.confidence, tastePalette.signalCount]);

  const cardStyle = {
    backgroundColor: colors.surface,
    borderRadius: componentRadii.card,
    gap: spacing[3],
    padding: spacing[4],
  } as const;

  const retakeQuiz = () =>
    navigation.navigate("OnboardingStack", { screen: "TasteQuiz", params: { mode: "profile" } });

  if (!hasPalate) {
    return (
      <ProfileScreenShell title="Taste Palette" testID="taste-palette-screen">
        <View style={cardStyle} testID="taste-palette-empty">
          <AppText variant="bodyBold">Your palette starts with a quick quiz</AppText>
          <AppText variant="bodySmall" tone="secondary">
            Six questions about spice, richness and the rest. Every save, like and review sharpens
            it after that.
          </AppText>
          <Button label="Take the taste quiz" onPress={retakeQuiz} />
        </View>
      </ProfileScreenShell>
    );
  }

  return (
    <ProfileScreenShell title="Taste Palette" testID="taste-palette-screen">
      <View style={cardStyle} testID="taste-palette-confidence">
        <AppText variant="h3">{CONFIDENCE_WORDS[tastePalette.confidence]}</AppText>
        <AppText variant="bodySmall" tone="secondary">
          {learnedFromSentence(tastePalette.signalCount)}
        </AppText>
        {tastePalette.drift ? (
          <AppText variant="bodySmall" testID="taste-palette-drift">
            {tastePalette.drift.sentence}
          </AppText>
        ) : null}
      </View>

      <View style={cardStyle} testID="taste-palette-axes">
        <View
          style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}
        >
          <AppText variant="bodyBold">Tune your taste palette</AppText>
          {undoVector ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setTasteVector(undoVector);
                setUndoVector(null);
              }}
              testID="taste-palette-undo"
              style={{
                alignItems: "center",
                justifyContent: "center",
                minHeight: 44,
                minWidth: 44,
                paddingHorizontal: spacing[2],
              }}
            >
              <AppText style={{ color: colors.orangeText }} variant="bodySmallBold">
                Undo
              </AppText>
            </Pressable>
          ) : null}
        </View>
        {tastePalette.axes.map((axis) => (
          <View key={axis.key} style={{ gap: spacing[1] }}>
            <LevelBar label={axis.label} level={axis.level} word={axis.word} />
            <View style={{ flexDirection: "row", gap: spacing[2], justifyContent: "flex-end" }}>
              <Pressable
                accessibilityLabel={`Decrease ${axis.label}`}
                accessibilityRole="button"
                disabled={axis.level <= 0}
                onPress={() => {
                  setUndoVector({ ...vector });
                  setTasteVector({ ...vector, [axis.key]: Math.max(0, axis.level - 1) });
                }}
                style={{
                  alignItems: "center",
                  backgroundColor: colors.bgSoft,
                  borderRadius: componentRadii.button,
                  height: 44,
                  justifyContent: "center",
                  minWidth: 44,
                }}
              >
                <AppText variant="bodyBold">-</AppText>
              </Pressable>
              <Pressable
                accessibilityLabel={`Increase ${axis.label}`}
                accessibilityRole="button"
                disabled={axis.level >= 10}
                onPress={() => {
                  setUndoVector({ ...vector });
                  setTasteVector({ ...vector, [axis.key]: Math.min(10, axis.level + 1) });
                }}
                style={{
                  alignItems: "center",
                  backgroundColor: colors.bgSoft,
                  borderRadius: componentRadii.button,
                  height: 44,
                  justifyContent: "center",
                  minWidth: 44,
                }}
              >
                <AppText variant="bodyBold">+</AppText>
              </Pressable>
            </View>
          </View>
        ))}
      </View>

      <View style={cardStyle} testID="taste-palette-learned-v3">
        <AppText variant="bodyBold">Learned preferences &amp; avoids</AppText>
        {!hasV3Signals ? (
          <AppText tone="muted" variant="bodySmall">
            Tap &ldquo;Sounds good&rdquo; or &ldquo;Not for me&rdquo; on any dish to teach Hungry
            what you love and what to avoid.
          </AppText>
        ) : (
          <View style={{ gap: spacing[3] }}>
            {v3Summary.avoidedTokenEntries.length > 0 ||
            v3Summary.penalizedFamilyEntries.length > 0 ||
            v3Summary.axisCeilingEntries.length > 0 ||
            v3Summary.dislikedDishEntries.length > 0 ? (
              <View style={{ gap: spacing[1.5] }}>
                <AppText variant="bodySmallBold" tone="secondary">
                  Avoiding (tap to remove)
                </AppText>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1.5] }}>
                  {v3Summary.dislikedDishEntries.map((item) => (
                    <Pressable
                      key={`dish-${item.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Stop hiding ${item.label}`}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        clearDishDislike(item.id);
                      }}
                      style={({ pressed }) => ({
                        backgroundColor: pressed ? colors.border : colors.bgSoft,
                        borderColor: colors.border,
                        borderRadius: radii.pill,
                        borderWidth: 1,
                        paddingHorizontal: spacing[3],
                        paddingVertical: spacing[1.5],
                      })}
                    >
                      <AppText variant="micro" style={{ fontWeight: "700" }}>
                        × {item.label}
                      </AppText>
                    </Pressable>
                  ))}
                  {v3Summary.avoidedTokenEntries.map((item) => (
                    <Pressable
                      key={`tok-${item.key}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Stop avoiding ${item.label}`}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        removeAvoidToken(item.key);
                      }}
                      style={({ pressed }) => ({
                        backgroundColor: pressed ? colors.border : colors.bgSoft,
                        borderColor: colors.border,
                        borderRadius: radii.pill,
                        borderWidth: 1,
                        paddingHorizontal: spacing[3],
                        paddingVertical: spacing[1.5],
                      })}
                    >
                      <AppText variant="micro" style={{ fontWeight: "700" }}>
                        × {item.label}
                      </AppText>
                    </Pressable>
                  ))}
                  {v3Summary.penalizedFamilyEntries.map((item) => (
                    <Pressable
                      key={`fam-${item.key}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Stop avoiding ${item.label}`}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        removeAvoidFamily(item.key);
                      }}
                      style={({ pressed }) => ({
                        backgroundColor: pressed ? colors.border : colors.bgSoft,
                        borderColor: colors.border,
                        borderRadius: radii.pill,
                        borderWidth: 1,
                        paddingHorizontal: spacing[3],
                        paddingVertical: spacing[1.5],
                      })}
                    >
                      <AppText variant="micro" style={{ fontWeight: "700" }}>
                        × {item.label}
                      </AppText>
                    </Pressable>
                  ))}
                  {v3Summary.axisCeilingEntries.map((item) => (
                    <Pressable
                      key={`ax-${item.key}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove limit ${item.label}`}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        removeAxisLimit(item.key);
                      }}
                      style={({ pressed }) => ({
                        backgroundColor: pressed ? colors.border : colors.bgSoft,
                        borderColor: colors.border,
                        borderRadius: radii.pill,
                        borderWidth: 1,
                        paddingHorizontal: spacing[3],
                        paddingVertical: spacing[1.5],
                      })}
                    >
                      <AppText variant="micro" style={{ fontWeight: "700" }}>
                        × {item.label}
                      </AppText>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {v3Summary.topLikes.length > 0 ? (
              <View style={{ gap: spacing[1.5] }}>
                <AppText variant="bodySmallBold" tone="secondary">
                  What you&apos;re enjoying
                </AppText>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1.5] }}>
                  {v3Summary.topLikes.slice(0, 6).map((item) => {
                    const label = item.feature
                      .replace(/^(family|tok|cuisine|type):/, "")
                      .replace(/^axis:([^:]+):(.*)$/, "$1 ($2)")
                      .replace(/_/g, " ");
                    return (
                      <View
                        key={item.feature}
                        style={{
                          backgroundColor: colors.orangeLight,
                          borderColor: colors.orange,
                          borderRadius: radii.pill,
                          borderWidth: 1,
                          paddingHorizontal: spacing[3],
                          paddingVertical: spacing[1.5],
                        }}
                      >
                        <AppText
                          variant="micro"
                          style={{ color: colors.orangeText, fontWeight: "700" }}
                        >
                          {label}
                        </AppText>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        )}
      </View>

      {tastePalette.loves.length > 0 ? (
        <View style={{ gap: spacing[2] }}>
          <AppText variant="h3" accessibilityRole="header">
            You keep coming back to
          </AppText>
          <FoodTypeChips rows={tastePalette.loves} testID="taste-palette-loves" />
        </View>
      ) : null}

      {tastePalette.skips.length > 0 ? (
        <View style={{ gap: spacing[2] }}>
          <AppText variant="h3" accessibilityRole="header">
            Not really your thing
          </AppText>
          <FoodTypeChips rows={tastePalette.skips} testID="taste-palette-skips" />
        </View>
      ) : null}

      {tastePalette.tryNext.length > 0 ? (
        <View style={{ gap: spacing[2] }}>
          <AppText variant="h3" accessibilityRole="header">
            Try next
          </AppText>
          <AppText variant="bodySmall" tone="secondary">
            Dishes that suit your palate and you have not tried yet.
          </AppText>
          <FoodTypeChips
            rows={tastePalette.tryNext}
            testID="taste-palette-try-next"
            onPress={(row) => navigation.navigate("SearchResults", { initialQuery: row.label })}
          />
        </View>
      ) : null}

      {tastePalette.shapedBy.length > 0 ? (
        <View style={cardStyle} testID="taste-palette-shaped-by">
          <AppText variant="bodyBold" accessibilityRole="header">
            What shaped it lately
          </AppText>
          {tastePalette.shapedBy.map((shaper) => {
            const info = infoFor(shaper.dishId);
            const name = info.status === "ready" ? info.name : "A dish";
            return (
              <Pressable
                key={shaper.id}
                testID={`taste-palette-shaper-${shaper.id}`}
                accessibilityRole="button"
                accessibilityHint="Opens the dish"
                onPress={() =>
                  shaper.dishId
                    ? navigation.navigate("DishDetail", {
                        dishId: shaper.dishId,
                        source: "profile",
                      })
                    : undefined
                }
                style={{ gap: 2, minHeight: 44, justifyContent: "center" }}
              >
                <AppText variant="bodySmall" numberOfLines={1}>
                  {shaper.action}: {name}
                </AppText>
                {shaper.moved ? (
                  <AppText variant="micro" tone="secondary">
                    {shaper.moved.change > 0 ? "More" : "Less"} {shaper.moved.label.toLowerCase()}
                  </AppText>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {peopleLinksEnabled() ? (
        <PeopleSuggestionsSection
          onOpen={(person) =>
            navigation.navigate("UserProfile", {
              authorId: person.userId,
              authorName: person.displayName,
              authorAvatarUrl: person.avatarUrl,
            })
          }
        />
      ) : null}

      <View style={cardStyle} testID="taste-palette-controls">
        <AppText variant="bodyBold">Recommendation controls</AppText>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: spacing[3],
            justifyContent: "space-between",
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodySmallBold">Learn from my activity</AppText>
            <AppText variant="micro" tone="secondary">
              Use saves, reviews, and meal confirmations to refine recommendations.
            </AppText>
          </View>
          <Switch
            testID="taste-palette-learning-toggle"
            accessibilityLabel="Learn from my activity"
            value={learningEnabled}
            onValueChange={(val) => {
              void Haptics.selectionAsync();
              setLearningEnabled(val);
            }}
            trackColor={{ false: colors.border, true: colors.orange }}
          />
        </View>
        {v3Summary.slotBudgetEntries.length > 0 ? (
          <View style={{ gap: spacing[1] }}>
            <AppText variant="micro" tone="secondary">
              Learned meal budgets:{" "}
              {v3Summary.slotBudgetEntries
                .map((b) => `${b.slot} ≤ S$${b.maxPrice.toFixed(2)}`)
                .join(" · ")}
            </AppText>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
          {prefStateV3.previousSnapshot ? (
            <Button
              testID="taste-palette-undo-feedback"
              label="Undo last feedback"
              size="sm"
              variant="secondary"
              fullWidth={false}
              onPress={() => {
                void Haptics.selectionAsync();
                undoLastFeedback();
              }}
            />
          ) : null}
          <Button
            testID="taste-palette-manage-hidden"
            label="Manage hidden dishes"
            size="sm"
            variant="secondary"
            fullWidth={false}
            onPress={() => navigation.navigate("BlockedAndHidden")}
          />
          <Button
            testID="taste-palette-reset-history"
            label="Reset recommendation history"
            size="sm"
            variant="ghost"
            fullWidth={false}
            onPress={() => {
              Alert.alert(
                "Reset recommendation history?",
                "Clears temporary snoozes, recently eaten cooldowns, and learned history.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Reset",
                    style: "destructive",
                    onPress: () => clearRecommendationHistory(),
                  },
                ],
              );
            }}
          />
        </View>
      </View>

      <Button label="Retake the taste quiz" variant="secondary" onPress={retakeQuiz} />
    </ProfileScreenShell>
  );
}
