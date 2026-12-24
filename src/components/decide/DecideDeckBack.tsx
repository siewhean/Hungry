import { View } from "react-native";

import { DECK_POSES } from "@/components/decide/DecideCardStack";
import { AppSymbol } from "@/components/ui";
import { useHungryTheme } from "@/theme";

const SYMBOL_SIZE = 72;

/** Three face-down cards: the deck before it is dealt. It names no dish, so it promises none. */
export function DecideDeckBack({ height }: { height: number }) {
  const { palette, radii } = useHungryTheme();
  const width = Math.round(height / 1.3);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={{ height, width }}
      testID="decide-deck-back"
    >
      {[2, 1, 0].map((index) => {
        const pose = DECK_POSES[index];
        return (
          <View
            key={index}
            style={{
              alignItems: "center",
              backgroundColor: palette.orange,
              borderColor: palette.inverseSurfaceStrong,
              borderRadius: radii.xl,
              borderWidth: 1,
              height,
              justifyContent: "center",
              opacity: pose.opacity,
              position: "absolute",
              transform: [
                { translateX: pose.x },
                { translateY: pose.y },
                { rotate: `${pose.rotate}deg` },
                { scale: pose.scale },
              ],
              width,
            }}
          >
            {index === 0 ? (
              <AppSymbol name="dish" color={palette.white} size={SYMBOL_SIZE} />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
