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
    /** Accent-coloured text that meets contrast on the canvas and on primarySoft. */
    text: string;
    amber: string;
    amberLight: string;
    statusFast: string;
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
    monoFont: string;
  };
}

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
      headerSurface: isDark ? "rgba(21, 27, 37, 0.78)" : "rgba(255, 255, 255, 0.84)",
      badgeGlass: isDark ? "rgba(36, 47, 64, 0.92)" : "rgba(255, 255, 255, 0.92)",
      heroCardGradient: isDark ? ["#1F2937", "#151B25"] : ["#FFF8F4", "#FFFFFF"],
      heroGlow: isDark ? "rgba(249, 115, 22, 0.22)" : "rgba(232, 83, 30, 0.14)",
    },
    border: {
      hairline: isDark ? "rgba(148, 163, 184, 0.16)" : "rgba(26, 46, 68, 0.08)",
      subtle: palette.border,
      activeGradient: isDark ? ["#F97316", "#F5A623"] : ["#E8531E", "#F5A623"],
    },
    accent: {
      primary: palette.orange,
      primaryControl: palette.orangeControl,
      primarySoft: palette.orangeLight,
      text: palette.accentText,
      amber: palette.amber,
      amberLight: palette.amberLight,
      statusFast: palette.statusFast,
      ctaBg: palette.orange,
      ctaText: palette.textOnOrange,
      badgeGradient: isDark ? ["#F97316", "#F5A623"] : ["#E8531E", "#F5A623"],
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
      sectionGap: 34,
      cardPadding: 18,
    },
    typography: {
      displayFont: "Nunito_800ExtraBold",
      bodyFont: "Nunito_400Regular",
      bodyMediumFont: "Nunito_500Medium",
      bodySemiFont: "Nunito_600SemiBold",
      bodyBoldFont: "Nunito_700Bold",
      monoFont: "DMMono_400Regular",
    },
  };
}
