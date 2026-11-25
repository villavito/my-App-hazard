import { Redirect } from "expo-router";

// The round "+" button in the middle of the bottom bar. Pressing it opens
// the Report Incident screen directly (see app/(tabs)/_layout.tsx), so this
// page is only reached by typing /new-report into a browser - send it on.
export default function NewReportTab() {
  return <Redirect href="/capture-incident" />;
}
