// How a reporter's own incident report is labelled. Shared by the Reports tab
// and the Home screen's "My latest report" card so both look the same.

export type ReportSummary = {
  id: string;
  category?: string;
  situation?: string;
  description?: string;
  location?: string;
  status?: string;
  involvedAgency?: string;
  createdAt?: { toDate: () => Date };
};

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
  if (status === "resolved") return "#34C759";
  if (status === "in_progress") return "#FF9500";
  return "#FF3B30";
}

// "pending", "in progress" or "resolved" (badges show it in capitals).
export function reportStatusLabel(status?: string) {
  return (status || "pending").replace("_", " ");
}
