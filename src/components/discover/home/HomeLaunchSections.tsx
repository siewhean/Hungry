import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { AppSymbol, AppText } from "@/components/ui";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { RecentReviewFeedEntry } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";

export function FreshHomeReviews({
  enabled,
  dishes,
  reloadKey,
  onSeeAll,
  onOpenDish,
}: {
  enabled: boolean;
  dishes: readonly DishDetail[];
  reloadKey: number;
  onSeeAll: () => void;
  onOpenDish: (dishId: string) => void;
}) {
  const { palette, spacing } = useHungryTheme();
  const accountId = useSessionStore((state) => state.authenticatedUserId);
  const queryKey = useMemo(
    () => [...new Set(dishes.map((dish) => dish.id))].slice(0, 100).join("\u001f"),
    [dishes],
  );
  const [result, setResult] = useState<{
    accountId: typeof accountId;
    queryKey: string;
    rows: RecentReviewFeedEntry[];
  }>();
  useEffect(() => {
    if (!enabled || !queryKey) return;
    let active = true;
    void getHungryService()
      .reviews.listRecentReviews({
        dishIds: queryKey.split("\u001f"),
        limit: 3,
      })
      .then((rows) => {
        if (active) setResult({ accountId, queryKey, rows });
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "DiscoverHome", action: "load_fresh_reviews" });
      });
    return () => {
      active = false;
    };
  }, [accountId, enabled, queryKey, reloadKey]);

  if (!enabled) return null;
  const rows =
    result && result.accountId === accountId && result.queryKey === queryKey ? result.rows : [];
  if (!rows.length) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fresh reviews near you. Browse reviews."
        onPress={onSeeAll}
        testID="home-fresh-reviews-empty"
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] }}
      >
        <AppText variant="bodyBold" style={{ flex: 1 }}>
          Fresh reviews near you
        </AppText>
        <AppText variant="bodySmall" tone="accent">
          See all
        </AppText>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: spacing[1] }} testID="home-fresh-reviews">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="See all reviews"
        onPress={onSeeAll}
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] }}
      >
        <AppText variant="h2" style={{ flex: 1 }}>
          Fresh reviews near you
        </AppText>
        <AppText variant="bodySmall" tone="accent">
          See all
        </AppText>
      </Pressable>
      {rows.map(({ dishId, dishName, review }) => (
        <Pressable
          key={review.id}
          accessibilityRole="button"
          accessibilityHint="Opens the dish"
          onPress={() => onOpenDish(dishId)}
          style={{
            minHeight: 44,
            borderTopWidth: 1,
            borderColor: palette.border,
            paddingVertical: spacing[2],
            flexDirection: "row",
            gap: spacing[2],
            alignItems: "center",
          }}
        >
          <View style={{ flex: 1 }}>
            <AppText variant="bodyBold" numberOfLines={1}>
              {dishName}
            </AppText>
            <AppText variant="bodySmall" tone="secondary" numberOfLines={2}>
              {review.text.trim() || `Reviewed by ${review.authorName}`}
            </AppText>
          </View>
          <AppSymbol name="chevronRight" size={16} color={palette.textMuted} />
        </Pressable>
      ))}
    </View>
  );
}
