// Admin screens (the incident list, dashboard chart, reports page and the
// pending badge) load their data once and stay open underneath the incident
// detail page. When an admin changes a report's status there, this tells
// them so they can update that one report in place, without reading every
// report from Firestore again.
type StatusListener = (incidentId: string, status: string) => void;

const listeners = new Set<StatusListener>();

export function onIncidentStatusChange(listener: StatusListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitIncidentStatusChange(incidentId: string, status: string) {
  listeners.forEach((listener) => {
    try {
      listener(incidentId, status);
    } catch (error) {
      console.error("Incident status listener failed:", error);
    }
  });
}

// Returns the list with that report's status changed, or the same list when
// the report isn't in it (so React skips a needless re-render).
export function withIncidentStatus<T extends { id: string; status?: string }>(
  incidents: T[],
  incidentId: string,
  status: string,
): T[] {
  if (!incidents.some((i) => i.id === incidentId && i.status !== status)) {
    return incidents;
  }
  return incidents.map((i) => (i.id === incidentId ? { ...i, status } : i));
}
