import { useEffect, useState } from "react";
import { View } from "react-native";

import { AppText, Button } from "@/components/ui";
import type { CatalogPlace, CatalogRawDishCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { useHungryTheme } from "@/theme";

export function ZoneStarterLists({ onOpenDish }: { onOpenDish: (dishId: string) => void }) {
  const { spacing } = useHungryTheme();
  const [places, setPlaces] = useState<CatalogPlace[]>([]);
  const [selected, setSelected] = useState<string>();
  const [dishes, setDishes] = useState<CatalogRawDishCard[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void getCatalogRawService()
      .listLaunchZonePlaces()
      .then((places) => {
        if (active) setPlaces(places);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setDishes([]);
    void getCatalogRawService()
      .listDishes({ buildingId: selected, sort: "quality", limit: 8 })
      .then((page) => {
        if (active) setDishes(page.items.filter((item) => item.buildingId === selected));
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt, selected]);

  if (places.length === 0) return null;
  return (
    <View style={{ gap: spacing[2] }}>
      <AppText accessibilityRole="header" variant="h3">
        Starter lists
      </AppText>
      {places.map((place) => (
        <View key={place.id} style={{ gap: spacing[2] }}>
          <Button
            label={`${place.name}: start here`}
            variant="secondary"
            onPress={() => setSelected(place.id === selected ? undefined : place.id)}
          />
          {selected === place.id ? (
            loading ? (
              <AppText tone="secondary">Loading dishes…</AppText>
            ) : loadFailed ? (
              <Button label="Retry" variant="secondary" onPress={() => setAttempt(attempt + 1)} />
            ) : dishes.length === 0 ? (
              <AppText tone="secondary">No dishes listed here yet.</AppText>
            ) : (
              dishes.map((dish) => (
                <Button
                  key={dish.id}
                  label={dish.name}
                  accessibilityLabel={`${dish.name} at ${dish.venueName}`}
                  variant="secondary"
                  onPress={() => onOpenDish(dish.id)}
                />
              ))
            )
          ) : null}
        </View>
      ))}
    </View>
  );
}
