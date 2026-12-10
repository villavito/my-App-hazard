// How a reporter's own incident report is labelled. Shared by the Reports tab
// and the Home screen's "My latest report" card so both look the same.

type FirestoreTime = { toDate: () => Date };

export type ReportSummary = {
  id: string;
  category?: string;
  situation?: string;
  description?: string;
  location?: string;
  status?: string;
  involvedAgency?: string;
  createdAt?: FirestoreTime;
  // Set when the report is sent and again each time an agency changes its
  // status - nothing else writes it.
  updatedAt?: FirestoreTime;
};

/**
 * A short reference for a report, e.g. "RPT-T6Q2KD", that the reporter can
 * quote to the agency, which sees the same one on the report. It is the time
 * in the report's ID ("<user>_<milliseconds>") in whole seconds, written in
 * base 36, so two reports only share one if they were sent in the same second.
 */
export function reportReference(id: string) {
  const ms = Number(id.split("_").pop());
  const code =
    Number.isFinite(ms) && ms > 0
      ? Math.floor(ms / 1000).toString(36)
      : id.replace(/[^a-z0-9]/gi, "").slice(-6);
  return `RPT-${code.toUpperCase()}`;
}

/**
 * When the report was resolved, or null while it isn't. The last status change
 * is what resolved it, and that is when `updatedAt` was last written.
 */
export function reportResolvedAt(report: {
  status?: string;
  createdAt?: FirestoreTime;
  updatedAt?: FirestoreTime;
}): Date | null {
  if (report.status !== "resolved" || !report.updatedAt?.toDate) return null;
  const resolved = report.updatedAt.toDate();
  const created = report.createdAt?.toDate?.();
  return created && resolved < created ? null : resolved;
}

/** "Nov 25, 3:10 PM", with the year when it isn't this year. */
export function formatReportTime(date: Date) {
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== new Date().getFullYear()
      ? { year: "numeric" as const }
      : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}

export function reportTitle(report: {
  category?: string;
  situation?: string;
  description?: string;
}) {
  return (
    report.category || report.situation || report.description || "Incident Report"
  );
}

export function reportStatusColor(status?: string) {
  if (status === "resolved") return "#10b981";
  if (status === "in_progress") return "#f59e0b";
  return "#ef4444";
}

// Open (pending or in progress) and resolved, on the Home screen's counts.
export const OPEN_COLOR = "#f59e0b";
export const RESOLVED_COLOR = "#10b981";

// "pending", "in progress" or "resolved" (badges show it in capitals).
export function reportStatusLabel(status?: string) {
  return (status || "pending").replace("_", " ");
}
