import type { EvaliaLocale } from "@evalia/sdk";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import {
  getTranslations,
  interpolate,
  type LocalePreference,
  type TranslationDict,
} from "./translations.ts";

function detectDeviceLocale(): EvaliaLocale {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().locale ?? "en";
    if (resolved.toLowerCase().startsWith("zh")) {
      return "zh-CN";
    }
  } catch {
    // Fallback to English if Intl is unavailable
  }
  return "en";
}

interface I18nContextValue {
  preference: LocalePreference;
  locale: EvaliaLocale;
  t: TranslationDict;
  fmt: (template: string, params?: Record<string, string | number>) => string;
  setPreference: (pref: LocalePreference) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  initialPreference = "auto",
  onPreferenceChange,
  children,
}: {
  initialPreference?: LocalePreference;
  onPreferenceChange?: (pref: LocalePreference) => void;
  children: ReactNode;
}) {
  const [preference, setPrefState] = useState<LocalePreference>(initialPreference);

  const setPreference = useCallback(
    (next: LocalePreference) => {
      setPrefState(next);
      onPreferenceChange?.(next);
    },
    [onPreferenceChange],
  );

  const locale: EvaliaLocale = preference === "auto" ? detectDeviceLocale() : preference;

  const value = useMemo<I18nContextValue>(
    () => ({
      preference,
      locale,
      t: getTranslations(locale),
      fmt: interpolate,
      setPreference,
    }),
    [preference, locale, setPreference],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return ctx;
}
