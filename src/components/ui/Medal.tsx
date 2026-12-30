import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useHungryTheme } from "@/theme";

export type MedalPlace = 1 | 2 | 3;

const NAMES: Record<MedalPlace, string> = { 1: "Gold", 2: "Silver", 3: "Bronze" };

/** "Gold", "Silver", "Bronze"; undefined below third place. */
export function medalName(place: number): string | undefined {
  return NAMES[place as MedalPlace];
}

/**
 * First, second or third in a food ranking: a flat disc on a plain ribbon. Decorative; the words
 * beside it (or the control's label) say which medal it is. `empty` is a place still to fill.
 */
export function Medal({
  place,
  size = 44,
  empty = false,
}: {
  place: MedalPlace;
  size?: number;
  empty?: boolean;
}) {
  const { palette } = useHungryTheme();
  const [disc, ring] = {
    1: [palette.rankGold, palette.rankGoldRing],
    2: [palette.rankSilver, palette.rankSilverRing],
    3: [palette.rankBronze, palette.rankBronzeRing],
  }[place];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: size, width: size }}
      testID={`medal-${NAMES[place].toLowerCase()}${empty ? "-empty" : ""}`}
    >
      <Svg width={size} height={size} viewBox="0 0 48 48">
        {empty ? (
          <Circle
            cx={24}
            cy={30}
            r={14}
            fill="none"
            stroke={ring}
            strokeWidth={2.4}
            strokeDasharray="4 4"
          />
        ) : (
          <>
            {/* The white edge is drawn first, so the medal reads on any photo. */}
            <Path
              d="M12 3h9l5 14-7 4zM36 3h-9l-5 14 7 4z"
              fill={palette.rankRibbon}
              stroke={palette.white}
              strokeWidth={3}
              strokeLinejoin="round"
            />
            <Path d="M12 3h9l5 14-7 4zM36 3h-9l-5 14 7 4z" fill={palette.rankRibbon} />
            <Circle cx={24} cy={30} r={16.5} fill={palette.white} />
            <Circle cx={24} cy={30} r={15} fill={disc} />
            <Circle cx={24} cy={30} r={9} fill="none" stroke={ring} strokeWidth={2.4} />
          </>
        )}
      </Svg>
    </View>
  );
}
