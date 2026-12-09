import { useMemo } from "react";
import { useColorScheme } from "react-native";
import { MD3DarkTheme, MD3LightTheme } from "react-native-paper";
import {
  DarkTheme as NavigationDarkTheme,
  DefaultTheme as NavigationDefaultTheme,
} from "@react-navigation/native";

export type AppColorPalette = {
  // Brand Blues
  primary: string;
  primaryHover: string;
  primaryDark: string;
  primaryLight: string;
  primaryBorder: string;
  primaryAccent: string;

  // Corporate Deep Navy
  navy: string;
  navyCard: string;
  navyBorder: string;

  // Typography & Text
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textPlaceholder: string;
  textInverse: string;

  // Background Surfaces
  bgCanvas: string;
  bgCard: string;
  bgCardSubtle: string;
  bgInput: string;

  // Borders & Dividers
  border: string;
  borderInput: string;
  borderFocus: string;

  // Status & Feedback
  success: string;
  successBg: string;
  successBorder: string;
  successText: string;

  warning: string;
  warningBg: string;
  warningBorder: string;
  warningText: string;

  danger: string;
  dangerBg: string;
  dangerBorder: string;
  dangerText: string;

  infoBg: string;
  infoBorder: string;
  infoText: string;

  star: string;
};

export const lightColors: AppColorPalette = {
  primary: "#2563EB",
  primaryHover: "#1D4ED8",
  primaryDark: "#1E3A8A",
  primaryLight: "#EFF6FF",
  primaryBorder: "#1D4ED8",
  primaryAccent: "#2563EB",

  navy: "#000000",
  navyCard: "#0A0A0A",
  navyBorder: "#18181B",

  textPrimary: "#000000",
  textSecondary: "#18181B",
  textMuted: "#52525B",
  textPlaceholder: "#71717A",
  textInverse: "#FFFFFF",

  bgCanvas: "#FFFFFF",
  bgCard: "#FFFFFF",
  bgCardSubtle: "#F4F4F5",
  bgInput: "#FFFFFF",

  border: "rgba(0, 0, 0, 0.35)",
  borderInput: "rgba(0, 0, 0, 0.55)",
  borderFocus: "#000000",

  success: "#16A34A",
  successBg: "#DCFCE7",
  successBorder: "#16A34A",
  successText: "#14532D",

  warning: "#D97706",
  warningBg: "#FEF3C7",
  warningBorder: "#D97706",
  warningText: "#78350F",

  danger: "#DC2626",
  dangerBg: "#FEE2E2",
  dangerBorder: "#DC2626",
  dangerText: "#7F1D1D",

  infoBg: "#EFF6FF",
  infoBorder: "#2563EB",
  infoText: "#1E3A8A",

  star: "#D97706",
};

export const darkColors: AppColorPalette = {
  primary: "#3B82F6",
  primaryHover: "#60A5FA",
  primaryDark: "#FFFFFF",
  primaryLight: "#121826",
  primaryBorder: "rgba(255, 255, 255, 0.7)",
  primaryAccent: "#60A5FA",

  navy: "#000000",
  navyCard: "#0A0A0A",
  navyBorder: "rgba(255, 255, 255, 0.6)",

  textPrimary: "#FFFFFF",
  textSecondary: "#E4E4E7",
  textMuted: "#A1A1AA",
  textPlaceholder: "#71717A",
  textInverse: "#000000",

  bgCanvas: "#000000",
  bgCard: "#0A0A0A",
  bgCardSubtle: "#141414",
  bgInput: "#050505",

  border: "rgba(255, 255, 255, 0.6)",
  borderInput: "rgba(255, 255, 255, 0.75)",
  borderFocus: "#FFFFFF",

  success: "#22C55E",
  successBg: "#052E16",
  successBorder: "#22C55E",
  successText: "#86EFAC",

  warning: "#FBBF24",
  warningBg: "#271502",
  warningBorder: "#FBBF24",
  warningText: "#FDE68A",

  danger: "#EF4444",
  dangerBg: "#2A0707",
  dangerBorder: "#EF4444",
  dangerText: "#FCA5A5",

  infoBg: "#0B162C",
  infoBorder: "#60A5FA",
  infoText: "#BFDBFE",

  star: "#FBBF24",
};

// Default export alias kept for backward compatibility
export const colors = lightColors;

export function getPaperTheme(isDark: boolean) {
  const c = isDark ? darkColors : lightColors;
  const base = isDark ? MD3DarkTheme : MD3LightTheme;
  return {
    ...base,
    dark: isDark,
    colors: {
      ...base.colors,
      primary: c.primary,
      onPrimary: "#FFFFFF",
      primaryContainer: c.primaryLight,
      onPrimaryContainer: c.primaryDark,

      secondary: c.textPrimary,
      onSecondary: c.textInverse,
      secondaryContainer: isDark ? "#FFFFFF" : "#000000",
      onSecondaryContainer: isDark ? "#000000" : "#FFFFFF",

      tertiary: c.warning,
      onTertiary: "#FFFFFF",
      tertiaryContainer: c.warningBg,
      onTertiaryContainer: c.warningText,

      surface: c.bgCard,
      onSurface: c.textPrimary,
      surfaceVariant: c.bgCardSubtle,
      onSurfaceVariant: c.textSecondary,

      background: c.bgCanvas,
      onBackground: c.textPrimary,

      outline: c.borderInput,
      outlineVariant: c.border,

      error: c.danger,
      onError: "#FFFFFF",
      errorContainer: c.dangerBg,
      onErrorContainer: c.dangerText,

      elevation: {
        ...base.colors.elevation,
        level0: "transparent",
        level1: c.bgCard,
        level2: c.bgCard,
        level3: c.bgCardSubtle,
        level4: c.bgCardSubtle,
        level5: c.bgCardSubtle,
      },
    },
  };
}

export function getNavigationTheme(isDark: boolean) {
  const c = isDark ? darkColors : lightColors;
  const base = isDark ? NavigationDarkTheme : NavigationDefaultTheme;
  return {
    ...base,
    dark: isDark,
    colors: {
      ...base.colors,
      primary: c.primary,
      background: c.bgCanvas,
      card: c.bgCard,
      text: c.textPrimary,
      border: c.border,
      notification: c.danger,
    },
  };
}

export const paperTheme = getPaperTheme(false);
export const navigationTheme = getNavigationTheme(false);

/**
 * Reactive hook following the device's system Light/Dark color scheme.
 */
export function useAppTheme() {
  const scheme = useColorScheme();
  const isDark = scheme === "dark";
  return useMemo(
    () => ({
      isDark,
      colors: isDark ? darkColors : lightColors,
      paperTheme: getPaperTheme(isDark),
      navigationTheme: getNavigationTheme(isDark),
    }),
    [isDark]
  );
}
