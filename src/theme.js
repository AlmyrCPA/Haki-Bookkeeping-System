// Light / Dark design tokens. Every screen color comes from these custom properties, set on
// <html data-theme="light|dark">. PDF and Excel outputs don't read them, and print always uses Light.
import React, { createContext, useContext, useEffect, useState } from "react";

export const THEME_STORAGE_KEY = "haki-theme";

export const TOKENS = {
  light: {
    "bg-app": "#F4F6F9",
    "bg-surface": "#FFFFFF",
    "bg-surface-raised": "#FFFFFF",
    "border": "#E3E7ED",
    "border-soft": "#EEF1F5",
    "border-strong": "#C9D1DB",
    "text-primary": "#1A2433",
    "text-heading": "#0F2A44",
    "text-secondary": "#5B6778",
    "text-muted": "#7D8796",
    "accent": "#1B5FBF",
    "accent-hover": "#154C99",
    "accent-soft": "#EAF2FF",
    "accent-contrast": "#FFFFFF",
    "sidebar-bg": "#0F2A44",
    "sidebar-text": "#C9D4E0",
    "sidebar-text-strong": "#FFFFFF",
    "sidebar-active-bg": "#1D4266",
    "sidebar-hover-bg": "rgba(255,255,255,0.07)",
    "sidebar-border": "rgba(255,255,255,0.12)",
    "table-header-bg": "#F1F4F8",
    "table-row-hover": "#F7F9FC",
    "table-row-alt": "#FBFCFD",
    "table-total-bg": "#EEF2F7",
    "negative": "#C62828",
    "positive": "#1E7E34",
    "success-bg": "#EAF7EE", "success-border": "#A8DDB5", "success-text": "#1E5631",
    "warning-bg": "#FFF7E6", "warning-border": "#F5C26B", "warning-text": "#7A4B00",
    "danger-bg": "#FDECEC", "danger-border": "#F0C4C4", "danger-text": "#B42318",
    "hl-quarter-bg": "#FFF5C2", "hl-quarter-text": "#3D3300",
    "hl-total-bg": "#FFDDA6", "hl-total-text": "#3D2600", "hl-total-border": "#E8A33D",
    "grp-sales": "#D6E2F5", "grp-purch": "#E2E5EA", "grp-cap": "#D5D9DF", "grp-other": "#FCE3D6",
    "overlay": "rgba(15,42,68,0.38)",
    "focus-ring": "0 0 0 3px rgba(27,95,191,.35)",
    "shadow-card": "0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.08)",
    "shadow-pop": "0 12px 32px rgba(15,42,68,0.18)",
    // Financial statement card (the former always-dark "pnl" skin) — light in Light, dark in Dark.
    "pnl-bg-1": "#FFFFFF", "pnl-bg-2": "#FFFFFF", "pnl-bg-3": "#EEF2F7", "pnl-border": "#E3E7ED",
    "pnl-text": "#1A2433", "pnl-text-strong": "#0F2A44", "pnl-text-dim": "#5B6778", "pnl-link": "#1B5FBF",
    "pnl-accent": "#1B5FBF", "pnl-accent-hover": "#154C99", "pnl-row-line": "#EEF1F5", "pnl-final": "#1E7E34",
    "pnl-input-focus": "#EAF2FF",
    "chart-grid": "#E3E7ED", "chart-axis": "#5B6778",
    "chart-1": "#1B5FBF", "chart-2": "#0F2A44", "chart-3": "#4A90D9", "chart-4": "#2E86AB",
    "chart-5": "#7EB2E3", "chart-6": "#123A66", "chart-7": "#9FC6EA", "chart-8": "#5B8AC4",
  },
  dark: {
    "bg-app": "#0F1620",
    "bg-surface": "#17202B",
    "bg-surface-raised": "#1E2936",
    "border": "#2A3646",
    "border-soft": "#222D3A",
    "border-strong": "#3A4758",
    "text-primary": "#E6EBF1",
    "text-heading": "#E6EBF1",
    "text-secondary": "#A5B0BE",
    "text-muted": "#808B9A",
    "accent": "#4C8DF6",
    "accent-hover": "#6AA2F8",
    "accent-soft": "#1E3350",
    "accent-contrast": "#0B121A",
    "sidebar-bg": "#0B121A",
    "sidebar-text": "#A5B0BE",
    "sidebar-text-strong": "#FFFFFF",
    "sidebar-active-bg": "#1A2635",
    "sidebar-hover-bg": "rgba(255,255,255,0.05)",
    "sidebar-border": "rgba(255,255,255,0.08)",
    "table-header-bg": "#1B2531",
    "table-row-hover": "#1F2A37",
    "table-row-alt": "#19222E",
    "table-total-bg": "#1E2936",
    "negative": "#FF7A7A",
    "positive": "#6FD08C",
    "success-bg": "#16301F", "success-border": "#2F6B43", "success-text": "#6FD08C",
    "warning-bg": "#2B2210", "warning-border": "#8A6A1F", "warning-text": "#F2C46D",
    "danger-bg": "#331A1C", "danger-border": "#6B2E33", "danger-text": "#FF9C9C",
    "hl-quarter-bg": "#2E2A12", "hl-quarter-text": "#F2E3A0",
    "hl-total-bg": "#3A2A12", "hl-total-text": "#F5CE8A", "hl-total-border": "#8A6A1F",
    "grp-sales": "#1E2D45", "grp-purch": "#222A35", "grp-cap": "#262D38", "grp-other": "#3A2A22",
    "overlay": "rgba(0,0,0,0.55)",
    "focus-ring": "0 0 0 3px rgba(76,141,246,.45)",
    "shadow-card": "none",
    "shadow-pop": "0 12px 32px rgba(0,0,0,0.5)",
    "pnl-bg-1": "#0B1220", "pnl-bg-2": "#121a2e", "pnl-bg-3": "#1a2338", "pnl-border": "#2a3550",
    "pnl-text": "#E8EDF7", "pnl-text-strong": "#FFFFFF", "pnl-text-dim": "#8b9ab3", "pnl-link": "#6AA3FF",
    "pnl-accent": "#3B82F6", "pnl-accent-hover": "#2f6fe0", "pnl-row-line": "rgba(255,255,255,0.04)", "pnl-final": "#22c55e",
    "pnl-input-focus": "#202b45",
    "chart-grid": "#2A3646", "chart-axis": "#A5B0BE",
    "chart-1": "#4C8DF6", "chart-2": "#9FC6EA", "chart-3": "#6FD08C", "chart-4": "#F2C46D",
    "chart-5": "#7EB2E3", "chart-6": "#C08BF2", "chart-7": "#FF9C7A", "chart-8": "#5BC0C8",
  },
};

const block = (vars) => Object.entries(vars).map(([k, v]) => `--${k}: ${v};`).join(" ");

// :root carries Light by default (and whenever data-theme is missing); Dark overrides it.
// Printing from the browser always uses Light.
export function themeTokenCss() {
  return `
    :root, :root[data-theme="light"] { color-scheme: light; ${block(TOKENS.light)} }
    :root[data-theme="dark"] { color-scheme: dark; ${block(TOKENS.dark)} }
    @media print { :root, :root[data-theme="dark"] { color-scheme: light; ${block(TOKENS.light)} } }
  `;
}

export function readStoredTheme() {
  try { const t = localStorage.getItem(THEME_STORAGE_KEY); return t === "dark" ? "dark" : "light"; } catch { return "light"; }
}

export function applyTheme(theme) {
  const t = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
  document.documentElement.style.background = ""; // the pre-paint fallback from index.html; body takes over
  try { localStorage.setItem(THEME_STORAGE_KEY, t); } catch { /* private mode */ }
}

export const ThemeContext = createContext({ theme: "light", setTheme: () => {} });
export const useTheme = () => useContext(ThemeContext);

// Recharts takes colors as SVG attributes, which can't use var(); resolve the tokens per theme.
export function useThemeColors() {
  const { theme } = useTheme();
  const [colors, setColors] = useState(() => TOKENS[theme] || TOKENS.light);
  useEffect(() => { setColors(TOKENS[theme] || TOKENS.light); }, [theme]);
  return colors;
}

export function ThemeProvider({ value, children }) {
  return React.createElement(ThemeContext.Provider, { value }, children);
}
