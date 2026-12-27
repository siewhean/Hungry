import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Badge,
  Button,
  PressableScale,
  SegmentedPillControl,
} from "@/components/ui";
import { AchievementBadgeArt } from "@/components/gamification/AchievementBadgeArt";
import {
  ACHIEVEMENT_REWARD_FLAIR,
  computeAchievements,
} from "@/features/achievements/achievements";
import { useAchievementInput } from "@/features/achievements/useAchievementInput";
import { BaoAvatarStill, BaoMascot } from "@/components/mascot/BaoMascot";
import { BAO_LOOK_LIST, BAO_LOOK_META, type BaoLookSlug } from "@/features/mascot/baoAssets";
import { getCostumeProgress } from "@/features/mascot/costumeUnlocks";
import {
  BASE_MUNCHY_PREVIEW,
  COSTUME_UNLOCK_TARGET,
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
 * Profile > Bao Wardrobe:
 * - 236pt live Rive Bao stage (default) with 5 interactive 3D looks (Classic, Burger, Sushi, Dumpling, Taco)
 * - Legacy Singapore Noodle Collection 01 (20-distinct-dish unlock badges) below
 */
export function MascotCustomisationScreen({ navigation }: Props) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const equippedBaoLook = useMascotStore((state) => state.equippedBaoLook);
  const equipBaoLook = useMascotStore((state) => state.equipBaoLook);
  const equippedCostumeSlug = useMascotStore((state) => state.equippedCostumeSlug);
  const equippedFlairAchievementId = useMascotStore((state) => state.equippedFlairAchievementId);
  const triedDishIdsByCostume = useMascotStore((state) => state.triedDishIdsByCostume);
  const unlockedSlugs = useMascotStore((state) => state.unlockedSlugs);
  const equipCostume = useMascotStore((state) => state.equipCostume);
  const equipAchievementFlair = useMascotStore((state) => state.equipAchievementFlair);
  const achievementInput = useAchievementInput();
  const unlockedFlairs = useMemo(
    () =>
      computeAchievements(achievementInput)
        .filter((row) => row.level >= ACHIEVEMENT_REWARD_FLAIR[row.id].unlockLevel)
        .map((row) => ({
          row,
          label: ACHIEVEMENT_REWARD_FLAIR[row.id].label,
        })),
    [achievementInput],
  );
  const equippedFlair = useMemo(
    () => unlockedFlairs.find((item) => item.row.id === equippedFlairAchievementId) ?? null,
    [equippedFlairAchievementId, unlockedFlairs],
  );

  const [previewMode, setPreviewMode] = useState<"bao" | "noodle">("bao");
  const [selectedBaoLook, setSelectedBaoLook] = useState<BaoLookSlug>(equippedBaoLook);
  const [selectedSlug, setSelectedSlug] = useState<NoodleCostumeSlug | null>(equippedCostumeSlug);
  const [selectedMood, setSelectedMood] = useState<MunchyMood>("happy");
  const [filter, setFilter] = useState<WardrobeFilter>("all");

  const activeBaoMeta = BAO_LOOK_META[selectedBaoLook] ?? BAO_LOOK_META.classic;
  const isBaoEquipped = selectedBaoLook === equippedBaoLook;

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
    <ProfileScreenShell title="Bao Wardrobe" testID="mascot-customisation-screen">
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
        {equippedFlair ? (
          <View
            testID="mascot-equipped-flair"
            style={{
              alignItems: "center",
              backgroundColor: palette.orangeLight,
              borderColor: palette.orange,
              borderRadius: radii.pill,
              borderWidth: 1,
              flexDirection: "row",
              gap: spacing[1.5],
              paddingHorizontal: spacing[2.5],
              paddingVertical: spacing[1],
              position: "absolute",
              right: spacing[3],
              top: spacing[3],
              zIndex: 2,
            }}
          >
            <AchievementBadgeArt
              icon={equippedFlair.row.icon}
              level={equippedFlair.row.level}
              totalLevels={equippedFlair.row.totalLevels}
              size={24}
            />
            <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
              {equippedFlair.label}
            </AppText>
          </View>
        ) : null}

        {previewMode === "bao" ? (
          <>
            <BaoMascot
              look={selectedBaoLook}
              size={236}
              showAura
              entrance="hop"
              interactive
              testID="mascot-stage-rive"
            />
            <View style={{ alignItems: "center", gap: spacing[1] }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
                <AppText variant="h2">{activeBaoMeta.fullName}</AppText>
                {isBaoEquipped ? <Badge label="Wearing" tone="success" /> : null}
              </View>
              <AppText tone="secondary" variant="bodySmall">
                {selectedBaoLook === "classic"
                  ? "Original Bao — always unlocked"
                  : "Bao 3D Collection · Interactive Rive look"}
              </AppText>
              <AppText tone="muted" variant="micro">
                Tap Bao to see a reaction
              </AppText>
            </View>
          </>
        ) : (
          <>
            <MunchyMascot
              costumeSlug={selectedSlug}
              mood={selectedMood}
              size={240}
              showAura
              entrance="hop"
              interactive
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
                  <PressableScale
                    key={mood.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    haptic
                    onPress={() => {
                      setSelectedMood(mood.id);
                    }}
                    style={{
                      backgroundColor: active ? palette.orangeControl : palette.bgSoft,
                      borderRadius: radii.pill,
                      minHeight: 44,
                      justifyContent: "center",
                      paddingHorizontal: spacing[3],
                      paddingVertical: spacing[2],
                    }}
                  >
                    <AppText
                      variant="micro"
                      style={{
                        color: active ? palette.textOnPrimary : palette.textSecondary,
                        fontWeight: "700",
                      }}
                    >
                      {mood.label}
                    </AppText>
                  </PressableScale>
                );
              })}
            </ScrollView>
          </>
        )}

        {/* Bao 3D Looks Selector (5 interactive Rive looks) */}
        <View style={{ gap: spacing[1.5], width: "100%" }} testID="bao-looks-strip">
          <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
            BAO OUTFITS ({BAO_LOOK_LIST.length})
          </AppText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing[2] }}
          >
            {BAO_LOOK_LIST.map((look) => {
              const selected = previewMode === "bao" && selectedBaoLook === look.slug;
              const wearing = equippedBaoLook === look.slug;
              return (
                <PressableScale
                  key={look.slug}
                  accessibilityRole="button"
                  accessibilityLabel={`${look.fullName}${wearing ? ", wearing" : ""}`}
                  testID={`bao-look-tile-${look.slug}`}
                  haptic
                  onPress={() => {
                    setPreviewMode("bao");
                    setSelectedBaoLook(look.slug);
                    equipBaoLook(look.slug);
                    confirmHaptic();
                  }}
                  style={{
                    alignItems: "center",
                    backgroundColor: selected ? palette.orangeLight : palette.bgSoft,
                    borderColor: selected ? palette.orange : palette.border,
                    borderRadius: radii.lg,
                    borderWidth: selected ? 2 : 1,
                    gap: spacing[1],
                    paddingHorizontal: spacing[2.5],
                    paddingVertical: spacing[2],
                    minWidth: 76,
                  }}
                >
                  <BaoAvatarStill look={look.slug} size={52} />
                  <AppText variant="micro" style={{ fontWeight: "700" }}>
                    {look.name}
                  </AppText>
                  <AppText variant="micro" tone={wearing ? "success" : "secondary"}>
                    {wearing ? "Wearing" : "Ready"}
                  </AppText>
                </PressableScale>
              );
            })}
          </ScrollView>
        </View>

        {/* Milestone Flair strip unlocked from Passport achievements */}
        <View style={{ gap: spacing[1.5], width: "100%" }} testID="mascot-milestone-flair-strip">
          <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
            MILESTONE FLAIR
          </AppText>
          {unlockedFlairs.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing[1.5] }}
            >
              <PressableScale
                accessibilityRole="button"
                accessibilityState={{ selected: equippedFlairAchievementId === null }}
                haptic
                onPress={() => equipAchievementFlair(null)}
                style={{
                  backgroundColor:
                    equippedFlairAchievementId === null ? palette.orangeLight : palette.bgSoft,
                  borderColor:
                    equippedFlairAchievementId === null ? palette.orange : palette.border,
                  borderRadius: radii.pill,
                  borderWidth: 1,
                  justifyContent: "center",
                  minHeight: 36,
                  paddingHorizontal: spacing[3],
                }}
              >
                <AppText variant="micro" style={{ fontWeight: "700" }}>
                  None
                </AppText>
              </PressableScale>
              {unlockedFlairs.map(({ row, label }) => {
                const active = equippedFlairAchievementId === row.id;
                return (
                  <PressableScale
                    key={row.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    haptic
                    onPress={() => equipAchievementFlair(active ? null : row.id)}
                    style={{
                      alignItems: "center",
                      backgroundColor: active ? palette.orangeLight : palette.bgSoft,
                      borderColor: active ? palette.orange : palette.border,
                      borderRadius: radii.pill,
                      borderWidth: 1,
                      flexDirection: "row",
                      gap: spacing[1.5],
                      minHeight: 36,
                      paddingHorizontal: spacing[2.5],
                    }}
                  >
                    <AchievementBadgeArt
                      icon={row.icon}
                      level={row.level}
                      totalLevels={row.totalLevels}
                      size={20}
                    />
                    <AppText
                      variant="micro"
                      style={{
                        color: active ? palette.orangeText : palette.text,
                        fontWeight: "700",
                      }}
                    >
                      {label}
                    </AppText>
                  </PressableScale>
                );
              })}
            </ScrollView>
          ) : (
            <Pressable onPress={() => navigation.navigate("PassportScreen")}>
              <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
                Earn your first Milestone medal in Passport to unlock Bao flair
              </AppText>
            </Pressable>
          )}
        </View>

        {/* Action area for legacy Noodle Collection: Wear/Remove or 20-distinct-dish progress */}
        {previewMode === "noodle" && (selectedSlug === null || selectedProgress?.unlocked) ? (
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
        ) : previewMode === "noodle" && selectedCostume && selectedProgress ? (
          <View style={{ gap: spacing[2.5], width: "100%" }}>
            <View style={{ gap: spacing[1] }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <AppText variant="bodySmallBold">
                  {selectedProgress.count} / {COSTUME_UNLOCK_TARGET} distinct {selectedCostume.name}{" "}
                  dishes tried
                </AppText>
                <AppText tone="secondary" variant="micro">
                  {selectedProgress.remaining} more to unlock
                </AppText>
              </View>
              <View
                style={{
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.pill,
                  height: 4,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    backgroundColor: palette.orangeControl,
                    borderRadius: radii.pill,
                    height: 4,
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

      {/* Noodle Collection header */}
      <View style={{ gap: spacing[0.5] }}>
        <AppText variant="bodyBold">Singapore Noodle Collection 01</AppText>
        <AppText variant="micro" tone="secondary">
          Try 20 different dishes of a noodle to unlock its outfit
        </AppText>
      </View>

      {/* Frosted Liquid Glass Filter Tabs */}
      <SegmentedPillControl
        glass
        testID="mascot-filter-tabs"
        options={[
          { value: "all", label: `All (${SINGAPORE_NOODLE_COLLECTION_01.length})` },
          { value: "unlocked", label: `Unlocked (${unlockedSlugs.length})` },
          {
            value: "in_progress",
            label: `In Progress (${SINGAPORE_NOODLE_COLLECTION_01.length - unlockedSlugs.length})`,
          },
        ]}
        value={filter}
        onChange={setFilter}
      />

      {/* 3-Column Wardrobe Grid */}
      <View
        style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
        testID="mascot-wardrobe-grid"
      >
        {filter === "all" ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setPreviewMode("noodle");
              setSelectedSlug(null);
            }}
            style={{
              alignItems: "center",
              backgroundColor: palette.surface,
              borderColor: selectedSlug === null ? palette.orange : palette.border,
              borderRadius: radii.lg,
              borderWidth: selectedSlug === null ? 2 : 1,
              gap: spacing[1],
              padding: spacing[2.5],
              flexBasis: "30%",
              flexGrow: 1,
              maxWidth: "32.5%",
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
              <AccessibleImage
                source={BASE_MUNCHY_PREVIEW}
                style={{ width: 52, height: 52 }}
                contentFit="contain"
                decorative
                accessibilityIgnoresInvertColors
              />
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
              onPress={() => {
                tapHaptic();
                setPreviewMode("noodle");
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
                flexBasis: "30%",
                flexGrow: 1,
                maxWidth: "32.5%",
              }}
            >
              <View
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 36,
                  overflow: "hidden",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <AccessibleImage
                  source={costume.previewImage}
                  style={{
                    width: 72,
                    height: 72,
                    opacity: progress.unlocked ? 1 : 0.7,
                    transform: [{ scale: 1.22 }],
                  }}
                  contentFit="contain"
                  decorative
                />
              </View>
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
                    : `${progress.count}/${COSTUME_UNLOCK_TARGET}`}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </ProfileScreenShell>
  );
}
