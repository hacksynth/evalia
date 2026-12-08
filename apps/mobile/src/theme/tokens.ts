import type { EvaliaRating, MasteryStatus } from "@evalia/sdk";

export type ThemeMode = "system" | "light" | "dark";

export interface EvaliaColors {
  primary: string;
  onPrimary: string;
  ink: string;
  body: string;
  mute: string;
  faint: string;
  hairline: string;
  hairlineStrong: string;
  hairlineSoft: string;
  canvas: string;
  canvasElevated: string;
  link: string;
  linkDeep: string;
  linkSoft: string;
  error: string;
  errorDeep: string;
  errorSoft: string;
  warning: string;
  warningSoft: string;
  warningDeep: string;
  violet: string;
  violetSoft: string;
  success: string;
  successSoft: string;
  tabBar: string;
  overlay: string;
}

export const LIGHT_COLORS: EvaliaColors = {
  primary: "#171717",
  onPrimary: "#ffffff",
  ink: "#171717",
  body: "#4d4d4d",
  mute: "#737373",
  faint: "#a1a1a1",
  hairline: "#ebebeb",
  hairlineStrong: "#d4d4d4",
  hairlineSoft: "#f2f2f2",
  canvas: "#fafafa",
  canvasElevated: "#ffffff",
  link: "#0070f3",
  linkDeep: "#0761d1",
  linkSoft: "#e6f0ff",
  error: "#ee0000",
  errorDeep: "#c50000",
  errorSoft: "#ffe5e5",
  warning: "#f5a623",
  warningSoft: "#ffefcf",
  warningDeep: "#ab570a",
  violet: "#7928ca",
  violetSoft: "#efe5fb",
  success: "#0d9488",
  successSoft: "#e6f7f5",
  tabBar: "#ffffff",
  overlay: "rgba(0, 0, 0, 0.45)",
};

export const DARK_COLORS: EvaliaColors = {
  primary: "#ffffff",
  onPrimary: "#0a0a0a",
  ink: "#ededed",
  body: "#a1a1a1",
  mute: "#737373",
  faint: "#525252",
  hairline: "#262626",
  hairlineStrong: "#404040",
  hairlineSoft: "#171717",
  canvas: "#0a0a0a",
  canvasElevated: "#111111",
  link: "#3291ff",
  linkDeep: "#0070f3",
  linkSoft: "#0c2340",
  error: "#ff5555",
  errorDeep: "#ff7b7b",
  errorSoft: "#331010",
  warning: "#f5a623",
  warningSoft: "#2e2009",
  warningDeep: "#f7b955",
  violet: "#b87cff",
  violetSoft: "#25153a",
  success: "#2dd4bf",
  successSoft: "#0c2c2a",
  tabBar: "#111111",
  overlay: "rgba(0, 0, 0, 0.72)",
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADIUS = {
  sm: 6,
  md: 12,
  lg: 16,
  full: 9999,
} as const;

export function getMasteryColor(status: MasteryStatus, colors: EvaliaColors): string {
  switch (status) {
    case "mastered":
      return colors.success;
    case "practicing":
      return colors.link;
    case "learning":
      return colors.violet;
    case "at_risk":
      return colors.error;
    default:
      return colors.faint;
  }
}

export function getMasterySoftBg(status: MasteryStatus, colors: EvaliaColors): string {
  switch (status) {
    case "mastered":
      return colors.successSoft;
    case "practicing":
      return colors.linkSoft;
    case "learning":
      return colors.violetSoft;
    case "at_risk":
      return colors.errorSoft;
    default:
      return colors.hairlineSoft;
  }
}

export function getRatingColor(rating: EvaliaRating, colors: EvaliaColors): string {
  switch (rating) {
    case 1:
      return colors.error;
    case 2:
      return colors.warningDeep;
    case 3:
      return colors.link;
    case 4:
      return colors.success;
  }
}

export function getRatingSoftBg(rating: EvaliaRating, colors: EvaliaColors): string {
  switch (rating) {
    case 1:
      return colors.errorSoft;
    case 2:
      return colors.warningSoft;
    case 3:
      return colors.linkSoft;
    case 4:
      return colors.successSoft;
  }
}
