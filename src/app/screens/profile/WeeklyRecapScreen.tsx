import { useEffect, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { PassportStampArt } from "@/components/gamification/PassportStampArt";
import { AccessibleImage, AppSymbol, AppText, Button } from "@/components/ui";
import { PASSPORT_STAMP_DEFINITIONS } from "@/constants/passportConfig";
import { singaporeWeekIndex } from "@/features/passport/weeklyStreak";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { reportError } from "@/lib/monitoring/reportError";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import type { PassportStampDefinition } from "@/types/domain";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "WeeklyRecap">;
type RecapItem = { id: string; name: string; imageUrl?: string; stallName?: string };
type Summary = {
  owner: string;
  week: number;
  dishes: RecapItem[];
  stalls: RecapItem[];
  awards: PassportStampDefinition[];
};

function RecapPlaces({ kind, items }: { kind: "stall" | "dish"; items: RecapItem[] }) {
  const { componentRadii, componentSizes, palette, spacing } = useHungryTheme();
  const stalls = kind === "stall";
  const empty = stalls ? "No stalls visited this week." : "No dishes logged this week.";

  return (
    <View style={{ gap: spacing[2] }} testID={stalls ? "recap-stalls" : "recap-dishes"}>
      <AppText variant="h3" accessibilityRole="header">
        {stalls ? "Where you went" : "What you ate"}
      </AppText>
      {items.length ? (
        <View
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderRadius: componentRadii.card,
            borderWidth: 1,
            paddingHorizontal: spacing[2],
          }}
        >
          {items.map(({ id, name, imageUrl, stallName }, index) => {
            const thumbnail = {
              borderRadius: componentRadii.iconButton,
              width: componentSizes.iconButton,
              height: componentSizes.iconButton,
            };
            const fallback = (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  ...thumbnail,
                  alignItems: "center",
                  backgroundColor: palette.bgSoft,
                  justifyContent: "center",
                }}
              >
                <AppSymbol name={kind} size={18} color={palette.textSecondary} />
              </View>
            );
            return (
              <View
                key={id}
                style={{
                  alignItems: "center",
                  borderColor: palette.border,
                  borderTopWidth: index === 0 ? 0 : 1,
                  flexDirection: "row",
                  gap: spacing[2],
                  paddingVertical: spacing[2],
                }}
              >
                {imageUrl ? (
                  <AccessibleImage
                    decorative
                    source={{ uri: imageUrl }}
                    style={thumbnail}
                    contentFit="cover"
                    fallback={fallback}
                    testID={`recap-photo-${kind}-${id}`}
                  />
                ) : (
                  fallback
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText variant="bodySmallBold">{name}</AppText>
                  {stallName ? (
                    <AppText variant="micro" tone="secondary">
                      {stallName}
                    </AppText>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <AppText variant="bodySmall" tone="secondary">
          {empty}
        </AppText>
      )}
    </View>
  );
}

function RecapAchievements({ awards, compact }: { awards: Summary["awards"]; compact: boolean }) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  return (
    <View style={{ gap: spacing[2] }} testID="recap-achievements">
      <AppText variant={compact ? "bodyBold" : "h3"} accessibilityRole="header">
        Achievements unlocked
      </AppText>
      {awards.length ? (
        awards.map((award) => (
          <View
            key={award.id}
            style={{
              alignItems: "center",
              backgroundColor: palette.passportPage,
              borderColor: palette.border,
              borderRadius: componentRadii.card,
              borderWidth: 1,
              gap: spacing[1],
              padding: spacing[2],
            }}
            testID={`recap-stamp-${award.id}`}
          >
            <PassportStampArt
              categoryId={award.categoryId}
              level={award.index}
              earned
              size={spacing[12]}
            />
            <AppText variant="bodySmallBold" style={{ textAlign: "center" }}>
              {award.title}
            </AppText>
          </View>
        ))
      ) : (
        <AppText variant="bodySmall" tone="secondary">
          No achievements unlocked this week.
        </AppText>
      )}
    </View>
  );
}

export function WeeklyRecapScreen({ route }: Props) {
  const { week } = route.params;
  const owner = useSessionStore((state) => state.authenticatedUserId);
  const { spacing } = useHungryTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 320 || fontScale >= 1.4;
  const [summary, setSummary] = useState<Summary>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    setFailed(false);
    const service = getHungryService();
    const inWeek = (value: string) => singaporeWeekIndex(Date.parse(value)) === week;
    void Promise.all([
      service.passport.getPassportProgressEvents(),
      service.passport.getPassportStamps(),
      service.reviews.getUserReviews(owner),
      getDataRepository().listStallInteractions?.(owner) ?? Promise.resolve([]),
    ])
      .then(async ([events, stamps, reviews, interactions]) => {
        const current = events.filter((event) => inWeek(event.createdAt));
        const ids = (type: string) =>
          current.flatMap((event) =>
            event.eventType === type && event.referenceId ? [event.referenceId] : [],
          );
        const dishIds = [
          ...new Set([
            ...ids("dish_tried"),
            ...reviews.flatMap((review) =>
              inWeek(review.createdAt) && review.dishId ? [review.dishId] : [],
            ),
          ]),
        ];
        const stallIds = [
          ...new Set([
            ...ids("stall_visited"),
            ...interactions.flatMap((stall) =>
              stall.isTried && stall.triedAt && inWeek(stall.triedAt) ? [stall.stallId] : [],
            ),
          ]),
        ];
        const details =
          dishIds.length || stallIds.length
            ? await service.discovery.getItemDetails({ dishIds, stallIds })
            : [];
        if (!active) return;
        const dishesById = new Map(
          details.flatMap((item) => (item.dishId ? [[item.dishId, item]] : [])),
        );
        const stallsById = new Map(
          details.flatMap((item) => (item.stallId && !item.dishId ? [[item.stallId, item]] : [])),
        );
        const awards = new Map<string, PassportStampDefinition>();
        for (const stamp of stamps) {
          if (!inWeek(stamp.createdAt)) continue;
          const award = PASSPORT_STAMP_DEFINITIONS.find(
            (definition) =>
              definition.categoryId === stamp.categoryId && definition.index === stamp.level - 1,
          );
          if (award) awards.set(award.id, award);
        }
        setSummary({
          owner,
          week,
          dishes: dishIds.map((id) => {
            const dish = dishesById.get(id);
            return {
              id,
              name: dish?.name ?? "Dish you logged",
              imageUrl: dish?.imageUrl,
              stallName: dish?.stallName,
            };
          }),
          stalls: stallIds.map((id) => {
            const stall = stallsById.get(id);
            return { id, name: stall?.name ?? "Stall you visited", imageUrl: stall?.imageUrl };
          }),
          awards: [...awards.values()],
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        reportError(error, { screen: "WeeklyRecap", action: "load_recap" });
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [owner, retry, week]);

  const visible = summary?.owner === owner && summary?.week === week ? summary : undefined;
  return (
    <ProfileScreenShell title="Your week in food">
      {failed ? (
        <>
          <AppText>Couldn’t load your weekly recap.</AppText>
          <Button label="Retry" onPress={() => setRetry((count) => count + 1)} />
        </>
      ) : visible ? (
        <View
          style={{ flexDirection: stacked ? "column" : "row", gap: spacing[3] }}
          testID="recap-sections"
        >
          <View style={{ flex: stacked ? undefined : 3, minWidth: 0, gap: spacing[4] }}>
            <RecapPlaces kind="stall" items={visible.stalls} />
            <RecapPlaces kind="dish" items={visible.dishes} />
          </View>
          <View style={{ flex: stacked ? undefined : 2, minWidth: 0 }}>
            <RecapAchievements awards={visible.awards} compact={!stacked && width < 360} />
          </View>
        </View>
      ) : (
        <AppText tone="secondary">Loading your recap…</AppText>
      )}
    </ProfileScreenShell>
  );
}
