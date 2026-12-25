import { type ComponentType } from "react";
import { View } from "react-native";
import type { SFSymbol } from "expo-symbols";
import type { LucideProps } from "@/components/ui/appSymbolIcons";

import { selectHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";
import { AppSymbol } from "./AppSymbol";
import { PressableScale } from "./PressableScale";
import { ProgressRing } from "./ProgressRing";
import { AppText } from "./AppText";

interface AppBottomTabItemProps {
  label: string;
  icon: ComponentType<LucideProps>;
  /** The SF Symbol drawn on iOS in place of `icon`; `focusedSymbol` is used while selected. */
  symbol?: SFSymbol;
  focusedSymbol?: SFSymbol;
  focused?: boolean;
  createAction?: boolean;
  showLabel?: boolean;
  color?: string;
  onPress: () => void;
  onPressIn?: () => void;
  accessibilityLabel?: string;
  /** 0 to 1: draws a thin progress ring around the icon (the next stamp). Hidden at 0 or less. */
  ringFraction?: number;
}

export function AppBottomTabItem({
  label,
  icon: Icon,
  symbol,
  focusedSymbol,
  focused = false,
  createAction = false,
  showLabel = true,
  color,
  onPress,
  onPressIn,
  accessibilityLabel,
  ringFraction,
}: AppBottomTabItemProps) {
  const { componentSizes, fontScaling, palette, spacing } = useHungryTheme();
  // orangeText keeps the small active label above 4.5:1 (brand orange is 3.69:1 on white).
  const resolvedColor = color ?? (focused ? palette.orangeText : palette.textMuted);
  // The icon only needs 3:1, so the selected glyph uses the brand orange as an outline.
  const iconColor = color ?? (focused ? palette.orange : palette.textMuted);

  return (
    <PressableScale
      onPress={() => {
        // Going to a tab you are already on stays quiet.
        if (!focused || createAction) selectHaptic();
        onPress();
      }}
      onPressIn={onPressIn}
      scaleTo={0.95}
      style={{
        alignItems: "center",
        flex: 1,
        gap: spacing[0.5],
        justifyContent: "center",
      }}
      accessibilityRole={createAction ? "button" : "tab"}
      accessibilityState={createAction ? {} : { selected: focused }}
      accessibilityLabel={accessibilityLabel ?? label}
    >
      <View
        style={{
          alignItems: "center",
          height: componentSizes.bottomTabIconSlotHeight,
          justifyContent: "center",
          width: componentSizes.bottomTabIconSlotWidth,
        }}
      >
        {ringFraction !== undefined && ringFraction > 0 ? (
          <View pointerEvents="none" style={{ position: "absolute" }}>
            <ProgressRing
              decorative
              fraction={ringFraction}
              size={8 + componentSizes.bottomTabIcon}
              strokeWidth={2.5}
            />
          </View>
        ) : null}
        {/* The write button is an ordinary tab glyph: same size, slot and colours as the rest. */}
        {symbol ? (
          <AppSymbol
            name={focused && focusedSymbol ? focusedSymbol : symbol}
            fallback={Icon}
            size={componentSizes.bottomTabIcon}
            color={iconColor}
          />
        ) : (
          <Icon color={iconColor} size={componentSizes.bottomTabIcon} />
        )}
      </View>
      {showLabel ? (
        <AppText
          variant="micro"
          numberOfLines={1}
          maxFontSizeMultiplier={fontScaling.tabLabelMaxMultiplier}
          style={{
            color: resolvedColor,
            fontSize: componentSizes.bottomTabLabelFontSize,
            fontWeight: focused ? "800" : "700",
            lineHeight: componentSizes.bottomTabLabelLineHeight,
          }}
        >
          {label}
        </AppText>
      ) : null}
    </PressableScale>
  );
}
