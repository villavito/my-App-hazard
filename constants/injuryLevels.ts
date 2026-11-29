// How badly people were hurt, picked by the reporter below the incident and
// saved on the incident as `injuryLevel` so responders can triage. Ordered
// from least to most severe.
export const INJURY_LEVELS = [
  "No Injury",
  "Minor (First Aid)",
  "Moderate (Medical Attention)",
  "Serious (Hospitalization)",
  "Critical (Life-threatening)",
  "Dead on the Spot",
] as const;

/**
 * An injury level as shown. "Dead on the Spot" used to be called "Fatality",
 * which older reports (and older copies of the app) still say.
 */
export function injuryLabel<T extends string | undefined>(level: T): T | string {
  return level === "Fatality" ? "Dead on the Spot" : level;
}

// Offered as well for incidents where the people may be out of the reporter's
// sight (missing, trapped, under water), so nobody has to guess.
export const UNKNOWN_INJURY = "Unknown";

const INJURY_MAY_BE_UNKNOWN = new Set([
  "Missing Person",
  "Residential Fire",
  "Commercial / Building Fire",
  "Landslide",
  "Earthquake Damage",
  "Drowning",
]);

/** The injury choices for an incident type, "Unknown" first when it applies. */
export function injuryLevelsFor(category: string): string[] {
  return INJURY_MAY_BE_UNKNOWN.has(category)
    ? [UNKNOWN_INJURY, ...INJURY_LEVELS]
    : [...INJURY_LEVELS];
}
