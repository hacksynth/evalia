import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useColorScheme } from "react-native";
import { DARK_COLORS, type EvaliaColors, LIGHT_COLORS, type ThemeMode } from "./tokens.ts";

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: "light" | "dark";
  isDark: boolean;
  colors: EvaliaColors;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  initialMode = "system",
  onModeChange,
  children,
}: {
  initialMode?: ThemeMode;
  onModeChange?: (mode: ThemeMode) => void;
  children: ReactNode;
}) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(initialMode);

  const setMode = useCallback(
    (next: ThemeMode) => {
      setModeState(next);
      onModeChange?.(next);
    },
    [onModeChange],
  );

  const resolved: "light" | "dark" =
    mode === "system" ? (systemScheme === "dark" ? "dark" : "light") : mode;

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      resolved,
      isDark: resolved === "dark",
      colors: resolved === "dark" ? DARK_COLORS : LIGHT_COLORS,
      setMode,
    }),
    [mode, resolved, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return ctx;
}
