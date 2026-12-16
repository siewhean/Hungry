import type { HungryPalette } from "@/theme/tokens";

export interface HungryPlusTheme {
  isDark: boolean;
  bg: {
    canvas: string;
    card: string;
    cardAlt: string;
    surface: string;
    headerSurface: string;
    badgeGlass: string;
    heroCardGradient: readonly [string, string];
    heroGlow: string;
  };
  border: {
    hairline: string;
    subtle: string;
    activeGradient: readonly [string, string];
  };
  accent: {
    primary: string;
    primaryControl: string;
    primarySoft: string;
    primaryText: string;
    amber: string;
    amberLight: string;
    warningText: string;
    statusFast: string;
    successSoft: string;
    infoSoft: string;
    ctaBg: string;
    ctaText: string;
    badgeGradient: readonly [string, string];
    passportCover: string;
    passportGold: string;
    passportPage: string;
    passportInk: string;
  };
  text: {
    primary: string;
    secondary: string;
    muted: string;
  };
  radii: {
    hero: number;
    card: number;
    icon: number;
    cta: number;
  };
  spacing: {
    screenPadding: number;
    sectionGap: number;
    cardPadding: number;
  };
  typography: {
    displayFont: string;
    bodyFont: string;
    bodyMediumFont: string;
    bodySemiFont: string;
    bodyBoldFont: string;
    numericFont: string;
  };
}

/**
 * Warm obsidian/espresso + terracotta/saffron/amber palette for Hungry+.
 * Derived 100% from the active HungryPalette (zero hardcoded hexes).
 */
export function getHungryPlusTheme(
  palette: HungryPalette,
  colorScheme: "light" | "dark",
): HungryPlusTheme {
  const isDark = colorScheme === "dark";

  return {
    isDark,
    bg: {
      canvas: palette.bg,
      card: isDark ? palette.surface : palette.surfaceRaised,
      cardAlt: palette.bgSoft,
      surface: isDark ? palette.surfaceRaised : palette.surface,
      headerSurface: palette.glassElevatedBg,
      badgeGlass: palette.glassElevatedBg,
      heroCardGradient: isDark
        ? [palette.surface, palette.bg]
        : [palette.orangeLight, palette.surface],
      heroGlow: palette.orangeLight,
    },
    border: {
      hairline: isDark ? palette.glassBorderHighlight : palette.border,
      subtle: palette.border,
      activeGradient: [palette.orangeControl, palette.amber],
    },
    accent: {
      primary: palette.orange,
      primaryControl: palette.orangeControl,
      primarySoft: palette.orangeLight,
      primaryText: palette.orangeText,
      amber: palette.amber,
      amberLight: palette.amberLight,
      warningText: palette.warningText,
      statusFast: palette.statusFast,
      successSoft: palette.successSoft,
      infoSoft: palette.infoSoft,
      ctaBg: palette.orangeControl,
      ctaText: palette.textOnPrimary,
      badgeGradient: [palette.orangeControl, palette.amber],
      passportCover: palette.passportCover,
      passportGold: palette.passportGold,
      passportPage: palette.passportPage,
      passportInk: palette.passportInk,
    },
    text: {
      primary: palette.text,
      secondary: palette.textSecondary,
      muted: palette.textMuted,
    },
    radii: {
      hero: 32,
      card: 22,
      icon: 14,
      cta: 999,
    },
    spacing: {
      screenPadding: 20,
      sectionGap: 32,
      cardPadding: 18,
    },
    typography: {
      displayFont: "Nunito_800ExtraBold",
      bodyFont: "Nunito_400Regular",
      bodyMediumFont: "Nunito_500Medium",
      bodySemiFont: "Nunito_600SemiBold",
      bodyBoldFont: "Nunito_700Bold",
      numericFont: "Nunito_600SemiBold",
    },
  };
}
