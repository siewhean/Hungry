import { View } from "react-native";

import { Badge, Medal, type MedalPlace } from "@/components/ui";

/** A dish's place on its photo: a medal for the first three, a small number after that. */
export function PlaceBadge({ place, size = 46 }: { place: number; size?: number }) {
  if (place <= 3) {
    return (
      <View pointerEvents="none" style={{ left: 4, position: "absolute", top: 2 }}>
        <Medal place={place as MedalPlace} size={size} />
      </View>
    );
  }
  return (
    <View pointerEvents="none" style={{ left: 8, position: "absolute", top: 8 }}>
      <Badge label={String(place)} tone="photo" />
    </View>
  );
}
