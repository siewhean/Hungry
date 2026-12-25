import { useEffect, useState } from "react";
import { View } from "react-native";

import { ReviewPickRow } from "@/components/review/ReviewFirstList";
import { AppText } from "@/components/ui";
import type { CatalogRawDishCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { useHungryTheme } from "@/theme";

const MAX_PICKS = 3;

export function ZoneFirstReviewDishes({
  onReview,
}: {
  onReview: (dish: CatalogRawDishCard) => void;
}) {
  const { semanticSpacing, spacing } = useHungryTheme();
  const [dishes, setDishes] = useState<CatalogRawDishCard[]>([]);

  useEffect(() => {
    let active = true;
    const catalog = getCatalogRawService();
    void catalog
      .listLaunchZonePlaces()
      .then(async (places) => {
        const nearby = await Promise.allSettled(
          places
            .slice(0, MAX_PICKS)
            .map((place) =>
              catalog
                .listDishes({ buildingId: place.id, sort: "quality", limit: MAX_PICKS })
                .then((page) => page.items.filter((dish) => dish.buildingId === place.id)),
            ),
        );
        const picks = new Map<string, CatalogRawDishCard>();
        for (const result of nearby) {
          if (result.status === "fulfilled") {
            for (const dish of result.value) picks.set(dish.id, dish);
          }
        }
        if (active) setDishes([...picks.values()].slice(0, MAX_PICKS));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  if (dishes.length === 0) return null;
  return (
    <View style={{ gap: spacing[2], paddingHorizontal: semanticSpacing.screenEdge }}>
      <AppText accessibilityRole="header" variant="h3">
        Tried something in Jurong West?
      </AppText>
      {dishes.map((dish) => (
        <ReviewPickRow
          key={dish.id}
          title={dish.name}
          subtitle={dish.venueName}
          accessibilityLabel={`Review ${dish.name} from ${dish.venueName}`}
          onPress={() => onReview(dish)}
        />
      ))}
    </View>
  );
}
