import type { Agency } from "./agencies";

// How serious an incident is, so admins can see at a glance what to answer
// first. It comes from the incident type the reporter picked (see
// constants/incidentCategories.ts); only for "Other" does the reporter choose
// it. It is separate from the injury level, which is about the people hurt.
//
// Low is blue and not green, and the badge is tinted and not solid, so it
// isn't mistaken for the Pending / In Progress / Resolved status next to it.
export const INCIDENT_LEVELS = [
  {
    key: "low",
    label: "Low",
    choice: "Low (Not urgent)",
    color: "#0B6BCB",
    darkColor: "#6CB6FF",
  },
  {
    key: "medium",
    label: "Medium",
    choice: "Medium (Needs attention soon)",
    color: "#B25E00",
    darkColor: "#FFB340",
  },
  {
    key: "high",
    label: "High",
    choice: "High (Someone may be in danger)",
    color: "#D70015",
    darkColor: "#FF7B72",
  },
] as const;

export type IncidentLevel = (typeof INCIDENT_LEVELS)[number];
export type IncidentLevelKey = IncidentLevel["key"];

// Keep the names the same as in INCIDENT_CATEGORIES. "Other" isn't listed: the
// reporter chooses its level.
const LEVEL_BY_CATEGORY: Record<Agency, Record<string, IncidentLevelKey>> = {
  PNP: {
    "Theft / Robbery": "medium",
    "Physical Assault": "high",
    "Vehicular Accident": "high",
    "Illegal Drugs": "medium",
    "Public Disturbance": "low",
    "Missing Person": "high",
  },
  BFP: {
    "Residential Fire": "high",
    "Commercial / Building Fire": "high",
    "Vehicle Fire": "high",
    "Grass / Forest Fire": "medium",
    "Electrical Fire": "high",
    "Gas Leak": "high",
  },
  LDRRMC: {
    Flood: "high",
    Landslide: "high",
    "Earthquake Damage": "high",
    "Typhoon Damage": "medium",
    "Fallen Tree / Debris": "medium",
    "Evacuation Needed": "high",
  },
  Barangay: {
    "Noise Complaint": "low",
    "Neighbor Dispute": "low",
    "Stray Animals": "low",
    "Garbage / Sanitation": "low",
    "Road Obstruction": "medium",
    "Streetlight / Utility Problem": "medium",
  },
  REDCROSS: {
    "Medical Emergency": "high",
    "Injury / Wound": "medium",
    Drowning: "high",
    "Mass Casualty": "high",
    "Blood Request": "medium",
  },
};

/** The level that goes with an incident type, or null (e.g. for "Other"). */
export function levelOfCategory(
  agency: string | null | undefined,
  category: string | null | undefined,
): IncidentLevelKey | null {
  if (!agency || !category) return null;
  return LEVEL_BY_CATEGORY[agency as Agency]?.[category] ?? null;
}

/**
 * A report's level. Reports from before levels existed get theirs from their
 * incident type too. Null when there is no telling (an old "Other" report).
 */
export function incidentLevelOf(incident: {
  involvedAgency?: string;
  category?: string;
  incidentLevel?: string | null;
}): IncidentLevel | null {
  const key =
    levelOfCategory(incident.involvedAgency, incident.category) ??
    incident.incidentLevel;
  return INCIDENT_LEVELS.find((level) => level.key === key) ?? null;
}
