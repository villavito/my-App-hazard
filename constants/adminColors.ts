// Colours for the admin dashboard: light mode taken from the dashboard design
// (white cards with thin grey borders on a near-white page, navy accents), dark
// mode from the admin pages' existing dark navy.
export type AdminColors = {
  page: string;
  card: string;
  border: string;
  // Headings and numbers.
  text: string;
  // Sentences under a heading.
  body: string;
  // Small captions, axis labels.
  muted: string;
  // Stat boxes and the table's header row.
  soft: string;
  // Navy icons and links.
  accent: string;
  // Behind the quick action icons.
  accentTint: string;
  // The trend chart's line, dots and fill.
  line: string;
  grid: string;
  // The empty part of the status bars and donut.
  track: string;
  // More incidents than before (bad) / fewer (good).
  up: string;
  down: string;
};

const LIGHT: AdminColors = {
  page: "#f8fafc",
  card: "#ffffff",
  border: "#e5e7eb",
  text: "#0f172a",
  body: "#475569",
  muted: "#6b7280",
  soft: "#f8fafc",
  accent: "#1e3a8a",
  accentTint: "#e0e8fb",
  line: "#2443a8",
  grid: "#e5e7eb",
  track: "#e5e8ed",
  up: "#b91c1c",
  down: "#15803d",
};

const DARK: AdminColors = {
  page: "#0a0a0f",
  card: "#1a1a2e",
  border: "#2a2a40",
  text: "#ffffff",
  body: "#cbd5e1",
  muted: "#94a3b8",
  soft: "#22223a",
  accent: "#93b4ff",
  accentTint: "#26305a",
  line: "#7b96ff",
  grid: "#2a2a40",
  track: "#2a2a40",
  up: "#f87171",
  down: "#4ade80",
};

export function adminColors(isDark: boolean): AdminColors {
  return isDark ? DARK : LIGHT;
}
