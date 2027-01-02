import { View } from "react-native";

import { Landing } from "@/components/onboarding/Landing";
import { useHungryTheme } from "@/theme";
import type { ReactNode } from "react";

const PLATE = 52;

type Props = {
  /** How many plates are set out. */
  slots: number;
  /** One picture per chosen dish, in the order chosen; extra ones are not drawn. */
  pictures: { id: string; picture: ReactNode }[];
};

/** Empty plates that fill up as dishes are chosen, so the goal is seen rather than counted. */
export function PickedPlates({ slots, pictures }: Props) {
  const { palette } = useHungryTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: "row", gap: 8 }}
    >
      {Array.from({ length: slots }, (_, slot) => {
        const picked = pictures[slot];
        return (
          <View
            key={slot}
            testID={picked ? "picked-plate-full" : "picked-plate-empty"}
            style={{
              alignItems: "center",
              backgroundColor: palette.bgSoft,
              borderColor: picked ? palette.orange : palette.border,
              borderRadius: PLATE / 2,
              borderStyle: picked ? "solid" : "dashed",
              borderWidth: 2,
              height: PLATE,
              justifyContent: "center",
              width: PLATE,
            }}
          >
            {picked ? (
              <Landing key={picked.id} fromY={-18} fromScale={1.35}>
                <View
                  style={{
                    borderRadius: PLATE / 2,
                    height: PLATE - 8,
                    overflow: "hidden",
                    width: PLATE - 8,
                  }}
                >
                  {picked.picture}
                </View>
              </Landing>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
