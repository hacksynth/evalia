export const SUPPORTED_LOCALES = ["en", "zh-CN"] as const;
export type EvaliaLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: EvaliaLocale = "zh-CN";
export const LOCALE_COOKIE = "evalia-locale";

export function normalizeLocale(value: string | undefined | null): EvaliaLocale {
  if (!value) return DEFAULT_LOCALE;
  if (value === "en" || value.toLowerCase().startsWith("en")) return "en";
  if (value === "zh-CN" || value.toLowerCase().startsWith("zh")) return "zh-CN";
  return DEFAULT_LOCALE;
}
