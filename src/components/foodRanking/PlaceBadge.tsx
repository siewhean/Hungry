import { View } from "react-native";

import { AppText, Medal, type MedalPlace } from "@/components/ui";
import { useHungryTheme } from "@/theme";

/** A dish's place on its photo: a medal for the first three, a small number after that. */
export function PlaceBadge({ place, size = 46 }: { place: number; size?: number }) {
  const { palette, radii } = useHungryTheme();
  if (place <= 3) {
    return (
      <View pointerEvents="none" style={{ left: 4, position: "absolute", top: 2 }}>
        <Medal place={place as MedalPlace} size={size} />
      </View>
    );
  }
  return (
    <View
      pointerEvents="none"
      style={{
        alignItems: "center",
        backgroundColor: palette.mediaScrimStrong,
        borderRadius: radii.pill,
        height: 26,
        justifyContent: "center",
        left: 8,
        minWidth: 26,
        paddingHorizontal: 6,
        position: "absolute",
        top: 8,
      }}
    >
      <AppText variant="micro" style={{ color: palette.white, fontWeight: "700" }}>
        {place}
      </AppText>
    </View>
  );
}
