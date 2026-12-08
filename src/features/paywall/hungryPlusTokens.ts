export const hungryPlusTokens = {
  bg: {
    canvas: "#110C09",
    card: "#1C1410",
    elevated: "#291D15",
    badgeGlass: "rgba(41, 29, 21, 0.86)",
    heroGlow: "rgba(255, 138, 43, 0.24)",
    heroGlowSoft: "rgba(255, 184, 48, 0.08)",
  },
  border: {
    hairline: "rgba(255, 224, 194, 0.09)",
    subtle: "rgba(255, 224, 194, 0.15)",
    activeGradient: ["#FF7A1A", "#FFD166"] as const,
  },
  accent: {
    primary: "#FF8A2B",
    gold: "#FFD166",
    coral: "#FF6B4A",
    jade: "#34D399",
    plum: "#A855F7",
    pillBg: "#FFE3C4",
    pillText: "#1A1008",
    badgeGradient: ["#FF6B2B", "#FFB830"] as const,
  },
  text: {
    primary: "#FFF8F2",
    secondary: "rgba(255, 240, 226, 0.72)",
    muted: "rgba(255, 240, 226, 0.45)",
  },
  radii: {
    hero: 28,
    card: 20,
    icon: 12,
    cta: 999,
  },
  spacing: {
    screenPadding: 20,
    sectionGap: 36,
    cardPadding: 18,
  },
  typography: {
    displayFont: "PlusJakartaSans-ExtraBold",
    bodyFont: "Inter-Regular",
    bodyMediumFont: "Inter-Medium",
    bodyBoldFont: "Inter-SemiBold",
  },
} as const;

export type HungryPlusTokens = typeof hungryPlusTokens;
