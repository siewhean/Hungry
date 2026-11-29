import { useEffect, useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { AppText, Button } from "@/components/ui";
import { PASSPORT_STAMP_DEFINITIONS } from "@/constants/passportConfig";
import { singaporeWeekIndex } from "@/features/passport/weeklyStreak";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { reportError } from "@/lib/monitoring/reportError";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "WeeklyRecap">;
type Summary = {
  owner: string;
  week: number;
  dishes: string[];
  stalls: string[];
  awards: string[];
};

export function WeeklyRecapScreen({ route }: Props) {
  const { week } = route.params;
  const owner = useSessionStore((state) => state.authenticatedUserId);
  const { spacing } = useHungryTheme();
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
        const awards = stamps
          .filter((stamp) => inWeek(stamp.createdAt))
          .flatMap((stamp) => {
            const title = PASSPORT_STAMP_DEFINITIONS.find(
              (definition) => definition.categoryId === stamp.categoryId,
            )?.title;
            return title ? [title] : [];
          });
        setSummary({
          owner,
          week,
          dishes: dishIds.map(
            (id) => details.find((item) => item.dishId === id)?.name ?? "Dish you logged",
          ),
          stalls: stallIds.map(
            (id) =>
              details.find((item) => item.stallId === id && !item.dishId)?.name ??
              "Stall you visited",
          ),
          awards: [...new Set(awards)],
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
        <>
          {(
            [
              ["What you ate", visible.dishes, "No dishes logged this week."],
              ["Where you went", visible.stalls, "No stalls visited this week."],
              ["Achievements unlocked", visible.awards, "No achievements unlocked this week."],
            ] as const
          ).map(([title, items, empty]) => (
            <View key={title} style={{ gap: spacing[2] }}>
              <AppText variant="h2" accessibilityRole="header">
                {title}
              </AppText>
              {items.length ? (
                items.map((name, index) => <AppText key={`${index}:${name}`}>{name}</AppText>)
              ) : (
                <AppText tone="secondary">{empty}</AppText>
              )}
            </View>
          ))}
        </>
      ) : (
        <AppText tone="secondary">Loading your recap…</AppText>
      )}
    </ProfileScreenShell>
  );
}
