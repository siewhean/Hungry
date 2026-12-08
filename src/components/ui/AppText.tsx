import type { PropsWithChildren } from "react";
import { StyleSheet, Text, type StyleProp, type TextProps, type TextStyle } from "react-native";

import { useHungryTheme } from "@/theme";

export type TextVariant =
  | "display"
  | "displayBold"
  | "displaySm"
  | "h1"
  | "h2"
  | "h3"
  | "bodyLarge"
  | "body"
  | "bodyBold"
  | "bodySmall"
  | "bodySmallBold"
  | "micro"
  | "price"
  | "code";

const NUNITO_WEIGHT_MAP: Record<string, string> = {
  "100": "Nunito_400Regular",
  "200": "Nunito_400Regular",
  "300": "Nunito_400Regular",
  "400": "Nunito_400Regular",
  normal: "Nunito_400Regular",
  "500": "Nunito_500Medium",
  "600": "Nunito_600SemiBold",
  "700": "Nunito_700Bold",
  bold: "Nunito_700Bold",
  "800": "Nunito_800ExtraBold",
  "900": "Nunito_800ExtraBold",
};

/**
 * Custom Google Fonts in React Native load each weight as its own PostScript family.
 * Combining a mismatched `fontWeight` with a named `fontFamily` causes iOS/Android to fall
 * back to the OS system font, so we resolve any `fontWeight` override to the matching loaded
 * `Nunito_*` face and clear the raw `fontWeight` property.
 */
function normalizeTextStyle(
  variant: TextVariant,
  style: StyleProp<TextStyle> | undefined,
): TextStyle | undefined {
  if (!style) return undefined;
  const flat = StyleSheet.flatten(style);
  if (!flat || !flat.fontWeight) return flat;
  if (variant === "code") {
    const { fontWeight: _unused, ...rest } = flat;
    return rest;
  }
  const mappedFamily =
    flat.fontFamily ?? NUNITO_WEIGHT_MAP[String(flat.fontWeight)] ?? "Nunito_700Bold";
  const { fontWeight: _unused, ...rest } = flat;
  return { ...rest, fontFamily: mappedFamily };
}

/**
 * Drop-in React Native Text replacement that always renders Hungry's standardised
 * Nunito typeface, resolving any `fontWeight` to the matching loaded `Nunito_*` face.
 */
export function StandardText({ style, ...props }: TextProps) {
  const flat = style ? StyleSheet.flatten(style) : undefined;
  const mappedFamily =
    flat?.fontFamily ??
    (flat?.fontWeight ? NUNITO_WEIGHT_MAP[String(flat.fontWeight)] : undefined) ??
    "Nunito_400Regular";
  const resolved: TextStyle = flat
    ? (() => {
        const { fontWeight: _unused, ...rest } = flat;
        return { ...rest, fontFamily: mappedFamily };
      })()
    : { fontFamily: mappedFamily };
  return <Text {...props} style={resolved} />;
}

interface AppTextProps extends TextProps {
  variant?: TextVariant;
  tone?: "default" | "secondary" | "muted" | "accent" | "inverse" | "success";
  style?: StyleProp<TextStyle>;
}

type FontScaling = ReturnType<typeof useHungryTheme>["fontScaling"];

/** How far a text variant may grow with the phone's text-size setting. */
export function getTextMaxFontSizeMultiplier(variant: TextVariant, fontScaling: FontScaling) {
  return variant === "display" || variant === "displayBold" || variant === "displaySm"
    ? fontScaling.displayMaxMultiplier
    : variant === "h1" || variant === "h2" || variant === "h3"
      ? fontScaling.headingMaxMultiplier
      : variant === "micro" || variant === "price" || variant === "code"
        ? fontScaling.compactMaxMultiplier
        : fontScaling.bodyMaxMultiplier;
}

export function AppText({
  children,
  variant = "body",
  tone = "default",
  style,
  maxFontSizeMultiplier,
  allowFontScaling,
  ...props
}: PropsWithChildren<AppTextProps>) {
  const { fontScaling, palette, typography } = useHungryTheme();

  const color =
    tone === "secondary"
      ? palette.textSecondary
      : tone === "muted"
        ? palette.textMuted
        : tone === "accent"
          ? palette.accentText
          : tone === "inverse"
            ? palette.textOnDark
            : tone === "success"
              ? palette.successText
              : palette.text;
  const defaultMaxFontSizeMultiplier = getTextMaxFontSizeMultiplier(variant, fontScaling);
  const resolvedStyle = normalizeTextStyle(variant, style);

  return (
    <Text
      {...props}
      allowFontScaling={allowFontScaling ?? true}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? defaultMaxFontSizeMultiplier}
      style={[
        typography[variant],
        {
          color,
        },
        resolvedStyle,
      ]}
    >
      {children}
    </Text>
  );
}
