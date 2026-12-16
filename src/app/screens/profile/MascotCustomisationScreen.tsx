import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { AppSymbol, AppText, Badge, Button } from "@/components/ui";
import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { getCostumeProgress } from "@/features/mascot/costumeUnlocks";
import {
  COSTUME_UNLOCK_TARGET,
  costumePreviewFor,
  SINGAPORE_NOODLE_COLLECTION_01,
} from "@/features/paywall/munchyCostumes";
import type { NoodleCostumeSlug } from "@/features/paywall/munchyCostumeMeta";
import { MunchyMascot, type MunchyMood } from "@/features/paywall/MunchyMascot";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { useMascotStore } from "@/store/useMascotStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "MascotCustomisation">;

type WardrobeFilter = "all" | "unlocked" | "in_progress";

const MOODS: readonly { id: MunchyMood; label: string }[] = [
  { id: "happy", label: "Happy" },
  { id: "excited", label: "Excited" },
  { id: "yummy", label: "Yummy" },
  { id: "surprised", label: "Surprised" },
  { id: "thinking", label: "Thinking" },
  { id: "winking", label: "Winking" },
];

/**
 * Profile > Munchy Wardrobe:
 * - 220pt live Rive Munchy stage + 6 mood pills
 * - Wear/Remove for Classic or unlocked costumes
 * - Distinct-dish progress bar (X of 20) + "Find <Dish> nearby" CTA for locked costumes
 * - 3-column All | Unlocked | In Progress grid using lightweight thumbnails that suit the theme
 */
export function MascotCustomisationScreen({ navigation }: Props) {
  const { colorScheme, componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const equippedCostumeSlug = useMascotStore((state) => state.equippedCostumeSlug);
  const triedDishIdsByCostume = useMascotStore((state) => state.triedDishIdsByCostume);
  const unlockedSlugs = useMascotStore((state) => state.unlockedSlugs);
  const equipCostume = useMascotStore((state) => state.equipCostume);

  const [selectedSlug, setSelectedSlug] = useState<NoodleCostumeSlug | null>(equippedCostumeSlug);
  const [selectedMood, setSelectedMood] = useState<MunchyMood>("happy");
  const [filter, setFilter] = useState<WardrobeFilter>("all");

  const selectedCostume = useMemo(
    () =>
      selectedSlug
        ? (SINGAPORE_NOODLE_COLLECTION_01.find((c) => c.slug === selectedSlug) ?? null)
        : null,
    [selectedSlug],
  );

  const selectedProgress = useMemo(() => {
    if (!selectedCostume) return null;
    return getCostumeProgress(selectedCostume.slug, triedDishIdsByCostume, unlockedSlugs);
  }, [selectedCostume, triedDishIdsByCostume, unlockedSlugs]);

  const filteredCostumes = useMemo(() => {
    return SINGAPORE_NOODLE_COLLECTION_01.filter((costume) => {
      const progress = getCostumeProgress(costume.slug, triedDishIdsByCostume, unlockedSlugs);
      if (filter === "unlocked") return progress.unlocked;
      if (filter === "in_progress") return !progress.unlocked;
      return true;
    });
  }, [filter, triedDishIdsByCostume, unlockedSlugs]);

  const isEquipped = selectedSlug === equippedCostumeSlug;

  return (
    <ProfileScreenShell title="Munchy Wardrobe" testID="mascot-customisation-screen">
      {/* Live Rive Stage (single Rive view for 60fps memory safety) */}
      <View
        style={[
          {
            alignItems: "center",
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderRadius: radii.xl,
            borderWidth: 1,
            gap: spacing[3],
            padding: spacing[4],
          },
          componentCornerCurve,
        ]}
      >
        <MunchyMascot
          costumeSlug={selectedSlug}
          mood={selectedMood}
          size={220}
          accessibilityLabel={
            selectedCostume ? `Munchy wearing the ${selectedCostume.name} outfit` : "Classic Munchy"
          }
          testID="mascot-stage-rive"
        />

        <View style={{ alignItems: "center", gap: spacing[1] }}>
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
            <AppText variant="h2">
              {selectedCostume ? `${selectedCostume.name} Munchy` : "Classic Munchy"}
            </AppText>
            {isEquipped ? <Badge label="Wearing" tone="success" /> : null}
          </View>
          <AppText tone="secondary" variant="bodySmall">
            {selectedCostume
              ? "Singapore Noodle Collection 01"
              : "Original Munchy — always unlocked"}
          </AppText>
        </View>

        {/* 6 Mood Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: spacing[1.5] }}
        >
          {MOODS.map((mood) => {
            const active = selectedMood === mood.id;
            return (
              <Pressable
                key={mood.id}
                accessibilityRole="button"
                accessibilityLabel={`${mood.label} mood`}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  tapHaptic();
                  setSelectedMood(mood.id);
                }}
                style={{
                  backgroundColor: active ? palette.orangeControl : palette.bgSoft,
                  borderRadius: radii.pill,
                  justifyContent: "center",
                  minHeight: 44,
                  paddingHorizontal: spacing[3],
                }}
              >
                <AppText
                  variant="micro"
                  style={{
                    color: active ? palette.textOnOrange : palette.textSecondary,
                    fontWeight: "700",
                  }}
                >
                  {mood.label}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Action area: Wear/Remove for unlocked, or 20-distinct-dish progress + Find nearby */}
        {selectedSlug === null || selectedProgress?.unlocked ? (
          <View style={{ flexDirection: "row", gap: spacing[2], width: "100%" }}>
            <Button
              label={isEquipped ? "Currently wearing" : "Wear costume"}
              disabled={isEquipped}
              onPress={() => {
                if (equipCostume(selectedSlug)) {
                  confirmHaptic();
                }
              }}
              style={{ flex: 1 }}
              testID="mascot-wear-button"
            />
            {equippedCostumeSlug !== null ? (
              <Button
                label="Remove costume"
                onPress={() => {
                  if (equipCostume(null)) {
                    tapHaptic();
                  }
                }}
                testID="mascot-remove-button"
                variant="secondary"
              />
            ) : null}
          </View>
        ) : selectedCostume && selectedProgress ? (
          <View style={{ gap: spacing[2.5], width: "100%" }}>
            <View style={{ gap: spacing[1] }}>
              {/* Wraps on a 375pt phone or at large text instead of squeezing both labels. */}
              <View
                style={{
                  columnGap: spacing[2],
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                }}
              >
                <AppText variant="bodySmallBold" style={{ flexShrink: 1 }}>
                  {selectedProgress.count} of {COSTUME_UNLOCK_TARGET} different{" "}
                  {selectedCostume.name} dishes tried
                </AppText>
                <AppText tone="secondary" variant="micro">
                  {selectedProgress.remaining} more to unlock
                </AppText>
              </View>
              <View
                accessibilityRole="progressbar"
                accessibilityLabel={`${selectedCostume.name} outfit progress`}
                accessibilityValue={{
                  min: 0,
                  max: COSTUME_UNLOCK_TARGET,
                  now: Math.min(COSTUME_UNLOCK_TARGET, selectedProgress.count),
                }}
                style={{
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.pill,
                  height: 8,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    backgroundColor: palette.orange,
                    borderRadius: radii.pill,
                    height: 8,
                    width: `${Math.max(4, Math.round(selectedProgress.ratio * 100))}%`,
                  }}
                />
              </View>
            </View>
            <Button
              label={`Find ${selectedCostume.name} nearby`}
              onPress={() =>
                navigation.navigate("SearchResults", {
                  initialQuery: selectedCostume.searchQuery,
                })
              }
              testID="mascot-find-nearby-button"
              variant="secondary"
            />
          </View>
        ) : null}
      </View>

      {/* Filter Tabs */}
      <View
        accessibilityRole="tablist"
        style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
        testID="mascot-filter-tabs"
      >
        {(
          [
            { id: "all", label: `All (${SINGAPORE_NOODLE_COLLECTION_01.length})` },
            { id: "unlocked", label: `Unlocked (${unlockedSlugs.length})` },
            {
              id: "in_progress",
              label: `In Progress (${SINGAPORE_NOODLE_COLLECTION_01.length - unlockedSlugs.length})`,
            },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(tab.id)}
              style={{
                backgroundColor: active ? palette.orangeControl : palette.surface,
                borderColor: active ? palette.orangeControl : palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                justifyContent: "center",
                minHeight: 44,
                paddingHorizontal: spacing[3],
              }}
            >
              <AppText
                variant="micro"
                style={{
                  color: active ? palette.textOnOrange : palette.textSecondary,
                  fontWeight: "700",
                }}
              >
                {tab.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {/* 3-Column Wardrobe Grid */}
      <View
        style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
        testID="mascot-wardrobe-grid"
      >
        {filter === "all" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Classic Munchy, ${equippedCostumeSlug === null ? "wearing" : "unlocked"}`}
            accessibilityState={{ selected: selectedSlug === null }}
            onPress={() => setSelectedSlug(null)}
            style={{
              alignItems: "center",
              backgroundColor: palette.surface,
              borderColor: selectedSlug === null ? palette.orange : palette.border,
              borderRadius: radii.lg,
              borderWidth: selectedSlug === null ? 2 : 1,
              gap: spacing[1],
              padding: spacing[2.5],
              width: "31.5%",
            }}
          >
            <View
              style={{
                alignItems: "center",
                backgroundColor: palette.bgSoft,
                borderRadius: 32,
                height: 64,
                justifyContent: "center",
                width: 64,
              }}
            >
              <AppSymbol color={palette.orange} name="streak" size={28} />
            </View>
            <AppText numberOfLines={1} variant="micro" style={{ fontWeight: "700" }}>
              Classic
            </AppText>
            <AppText tone="success" variant="micro">
              {equippedCostumeSlug === null ? "Wearing" : "Unlocked"}
            </AppText>
          </Pressable>
        ) : null}

        {filteredCostumes.map((costume) => {
          const progress = getCostumeProgress(costume.slug, triedDishIdsByCostume, unlockedSlugs);
          const selected = selectedSlug === costume.slug;
          const wearing = equippedCostumeSlug === costume.slug;
          return (
            <Pressable
              key={costume.slug}
              accessibilityRole="button"
              accessibilityLabel={`${costume.name} outfit, ${
                wearing
                  ? "wearing"
                  : progress.unlocked
                    ? "unlocked"
                    : `${progress.count} of ${COSTUME_UNLOCK_TARGET} dishes tried`
              }`}
              accessibilityState={{ selected }}
              onPress={() => {
                tapHaptic();
                setSelectedSlug(costume.slug);
              }}
              testID={`mascot-tile-${costume.slug}`}
              style={{
                alignItems: "center",
                backgroundColor: palette.surface,
                borderColor: selected ? palette.orange : palette.border,
                borderRadius: radii.lg,
                borderWidth: selected ? 2 : 1,
                gap: spacing[1],
                padding: spacing[2.5],
                width: "31.5%",
              }}
            >
              <AccessibleImage
                decorative
                source={costumePreviewFor(costume, colorScheme) as never}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 32,
                  opacity: progress.unlocked ? 1 : 0.7,
                }}
                contentFit="contain"
              />
              <AppText numberOfLines={1} variant="micro" style={{ fontWeight: "700" }}>
                {costume.name}
              </AppText>
              <AppText
                variant="micro"
                tone={wearing ? "success" : progress.unlocked ? "accent" : "secondary"}
              >
                {wearing
                  ? "Wearing"
                  : progress.unlocked
                    ? "Unlocked"
                    : `${progress.count} of ${COSTUME_UNLOCK_TARGET}`}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </ProfileScreenShell>
  );
}
