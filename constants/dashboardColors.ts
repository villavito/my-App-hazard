// Colours for the Home dashboard's cards: white cards with a thin border in
// light mode (taken from the dashboard design), and the app's usual dark greys
// in dark mode.
export type DashboardColors = {
  card: string;
  border: string;
  // The border of a card that stands out (the latest report).
  raisedBorder: string;
  // The strip along the bottom of a card ("See all reports").
  footer: string;
  // Headings and big numbers.
  text: string;
  // The weather description.
  secondary: string;
  // Text such as when and where a report was made.
  body: string;
  // Details under a heading.
  muted: string;
  // Small labels such as "TODAY".
  label: string;
  // Background of small tags such as "Local Time".
  chip: string;
  divider: string;
  // Blue icons.
  accent: string;
  // Blue text, such as the chance of rain.
  accentText: string;
  // Background behind the weather icon.
  accentTint: string;
  // The month on the date card.
  month: string;
  // The all-clear tick and the circle behind it.
  success: string;
  successTint: string;
};

const LIGHT: DashboardColors = {
  card: "#fff",
  border: "#e4eaf1",
  raisedBorder: "#cbd5e1",
  footer: "#f5f7fa",
  text: "#0f172a",
  secondary: "#334155",
  body: "#475569",
  muted: "#64748b",
  label: "#94a3b8",
  chip: "#f1f5f9",
  divider: "#f1f5f9",
  accent: "#0070f3",
  accentText: "#005cc5",
  accentTint: "#eff6ff",
  month: "#92400e",
  success: "#059669",
  successTint: "#ecfdf5",
};

const DARK: DashboardColors = {
  card: "#1a1a1a",
  border: "#2a2a2a",
  raisedBorder: "#3a3a3a",
  footer: "#202020",
  text: "#fff",
  secondary: "#cbd5e1",
  body: "#cbd5e1",
  muted: "#94a3b8",
  label: "#64748b",
  chip: "#262a31",
  divider: "#2a2a2a",
  accent: "#4da3ff",
  accentText: "#4da3ff",
  accentTint: "rgba(77, 163, 255, 0.14)",
  month: "#fdba74",
  success: "#34d399",
  successTint: "rgba(52, 211, 153, 0.14)",
};

export function dashboardColors(isDark: boolean): DashboardColors {
  return isDark ? DARK : LIGHT;
}
