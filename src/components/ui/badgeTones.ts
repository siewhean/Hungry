import type { HungryPalette } from "@/theme/tokens";

/** "photo" is for a label laid over a photo; "amber" is the warning colour used for a highlight. */
export type BadgeTone =
  | "neutral"
  | "orange"
  | "amber"
  | "success"
  | "warning"
  | "error"
  | "info"
  | "photo";

type BadgeToneStyles = {
  bg: string;
  text: string;
};

export function getBadgeToneStyles(palette: HungryPalette, tone: BadgeTone): BadgeToneStyles {
  switch (tone) {
    case "orange":
      return { bg: palette.orangeLight, text: palette.orangeText };
    case "amber":
    case "warning":
      return { bg: palette.warningSoft, text: palette.warningText };
    case "success":
      return { bg: palette.successSoft, text: palette.successText };
    case "error":
      return { bg: palette.errorSoft, text: palette.errorText };
    case "info":
      return { bg: palette.infoSoft, text: palette.infoText };
    case "photo":
      return { bg: palette.mediaScrimStrong, text: palette.white };
    case "neutral":
    default:
      return { bg: palette.pillFill, text: palette.textSecondary };
  }
}
