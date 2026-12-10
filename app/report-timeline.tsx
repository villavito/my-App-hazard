import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ReportOverview } from "../components/LatestReportCard";
import { agencyName } from "../constants/agencies";
import { dashboardColors } from "../constants/dashboardColors";
import { useAuth } from "../contexts/AuthContext";
import {
  getIncidentById,
  getReportUpdates,
  isAgencyMessage,
} from "../services/firestoreService";
import {
  formatReportTime,
  type ReportSummary,
  reportStatusColor,
} from "../utils/reportDisplay";
import { useColorScheme } from "../utils/useColorScheme";

type Entry = {
  key: string;
  at: Date | null;
  kind: "submitted" | "status" | "note";
  // The status it changed to, for a status entry.
  status?: string;
  title: string;
  body?: string;
};

type PageState =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      report: ReportSummary;
      entries: Entry[];
      notes: number;
      // The agency's updates couldn't be loaded, only the report itself.
      updatesFailed: boolean;
    };

const STATUS_TITLES: Record<string, string> = {
  pending: "Back to pending",
  in_progress: "In progress",
  resolved: "Resolved",
};

function statusBody(status: string, agency: string) {
  if (status === "resolved") return `${agency} marked your report as resolved.`;
  if (status === "in_progress") return `${agency} is working on your report.`;
  return `${agency} set your report back to pending.`;
}

const timeOf = (entry: Entry) =>
  entry.at?.getTime() ?? Number.MAX_SAFE_INTEGER;

// Sent, each status change and each message from the agency, oldest first.
// The updates come from the reporter's notifications, which they can delete,
// so the report's own status is added when its update is missing.
function buildTimeline(report: ReportSummary, updates: any[]): Entry[] {
  const agency = report.involvedAgency;
  const agencyFull = agencyName(agency);
  const entries: Entry[] = [
    {
      key: "submitted",
      at: report.createdAt?.toDate?.() ?? null,
      kind: "submitted",
      title: "Report submitted",
      body: agency ? `Sent to ${agencyFull}.` : undefined,
    },
  ];

  let lastStatus = "pending";
  for (const update of updates) {
    const at: Date | null = update.createdAt?.toDate?.() ?? null;
    if (isAgencyMessage(update)) {
      entries.push({
        key: update.id,
        at,
        kind: "note",
        title: `Note from ${update.agency || agency || "the agency"}`,
        body: update.message,
      });
    } else if (typeof update.status === "string") {
      entries.push({
        key: update.id,
        at,
        kind: "status",
        status: update.status,
        title: STATUS_TITLES[update.status] ?? update.status.replace("_", " "),
        body: statusBody(update.status, agencyFull),
      });
      lastStatus = update.status;
    }
  }

  const current = report.status || "pending";
  if (current !== lastStatus && current !== "pending") {
    entries.push({
      key: "current-status",
      at: report.updatedAt?.toDate?.() ?? null,
      kind: "status",
      status: current,
      title: STATUS_TITLES[current] ?? current.replace("_", " "),
      body: statusBody(current, agencyFull),
    });
  }

  return entries.sort((a, b) => timeOf(a) - timeOf(b));
}

// One report's history for its reporter: when it was sent, each status
// change, and the agency's notes (its messages about the report). Opened from
// "View timeline & notes" on the Home screen. No back arrow, like the other
// pages: the phone's or browser's back button returns to Home.
export default function ReportTimelineScreen() {
  const isDark = useColorScheme() === "dark";
  const colors = dashboardColors(isDark);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState<PageState>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    // While a browser refresh is still restoring the sign-in, keep waiting.
    if (!user || !id) {
      if (!authLoading) setState({ status: "error" });
      return;
    }
    const [reportResult, updatesResult] = await Promise.all([
      getIncidentById(id),
      getReportUpdates(user.uid, id),
    ]);
    if (!reportResult.success || !reportResult.data) {
      // Keep what is already shown; only report a failure if nothing is.
      setState((prev) => (prev.status === "ready" ? prev : { status: "error" }));
      return;
    }
    const report = reportResult.data as ReportSummary;
    const updates = updatesResult.success ? updatesResult.data : [];
    setState({
      status: "ready",
      report,
      entries: buildTimeline(report, updates),
      notes: updates.filter(isAgencyMessage).length,
      updatesFailed: !updatesResult.success,
    });
  }, [user, authLoading, id]);

  // Also reloads on coming back to the page, in case an agency wrote since.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const pageBackground = isDark ? "#000" : "#f5f5f5";
  const cardStyle = [
    styles.card,
    { backgroundColor: colors.card, borderColor: colors.border },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: pageBackground }]}>
      <View
        style={[styles.header, { backgroundColor: isDark ? "#1a1a1a" : "#fff" }]}
      >
        <Text style={[styles.headerTitle, { color: isDark ? "#fff" : "#000" }]}>
          {"Timeline & Notes"}
        </Text>
      </View>

      {state.status === "loading" ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.accent}
            />
          }
        >
          {state.status === "error" ? (
            <Text style={[styles.message, { color: colors.muted }]}>
              Couldn&apos;t load this report. Pull down to try again.
            </Text>
          ) : (
            <>
              <View style={cardStyle}>
                <ReportOverview report={state.report} isDark={isDark} />
                {state.report.category && state.report.description ? (
                  <Text style={[styles.details, { color: colors.body }]}>
                    {state.report.description}
                  </Text>
                ) : null}
                {state.report.involvedAgency ? (
                  <>
                    <View
                      style={[styles.divider, { backgroundColor: colors.divider }]}
                    />
                    <Text style={[styles.unit, { color: colors.muted }]}>
                      Assigned Unit: {agencyName(state.report.involvedAgency)}
                    </Text>
                  </>
                ) : null}
              </View>

              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                TIMELINE
              </Text>
              <View style={cardStyle}>
                {state.entries.map((entry, index) => {
                  const last = index === state.entries.length - 1;
                  const color =
                    entry.kind === "note"
                      ? colors.accent
                      : entry.kind === "status"
                        ? reportStatusColor(entry.status)
                        : colors.muted;
                  return (
                    <View key={entry.key} style={styles.entry}>
                      <View style={styles.rail}>
                        <View style={[styles.dot, { backgroundColor: color }]} />
                        {last ? null : (
                          <View
                            style={[styles.line, { backgroundColor: colors.border }]}
                          />
                        )}
                      </View>
                      <View style={[styles.entryContent, !last && styles.entryGap]}>
                        <View style={styles.entryTop}>
                          <Text style={[styles.entryTitle, { color: colors.text }]}>
                            {entry.title}
                          </Text>
                          {entry.at ? (
                            <Text style={[styles.entryTime, { color: colors.muted }]}>
                              {formatReportTime(entry.at)}
                            </Text>
                          ) : null}
                        </View>
                        {entry.body && entry.kind === "note" ? (
                          <View style={[styles.note, { backgroundColor: colors.chip }]}>
                            <Text style={[styles.noteText, { color: colors.body }]}>
                              {entry.body}
                            </Text>
                          </View>
                        ) : entry.body ? (
                          <Text style={[styles.entryBody, { color: colors.muted }]}>
                            {entry.body}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
                {state.updatesFailed ? (
                  <Text style={[styles.footnote, { color: colors.muted }]}>
                    Couldn&apos;t load the agency&apos;s updates. Pull down to try
                    again.
                  </Text>
                ) : state.notes === 0 ? (
                  <Text style={[styles.footnote, { color: colors.muted }]}>
                    No notes from {state.report.involvedAgency || "the agency"}{" "}
                    yet.
                  </Text>
                ) : null}
              </View>
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "700",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    padding: 20,
    paddingBottom: 32,
  },
  message: {
    fontSize: 14,
    textAlign: "center",
    marginTop: 40,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  details: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 10,
  },
  divider: {
    height: 1,
    marginTop: 14,
    marginBottom: 12,
  },
  unit: {
    fontSize: 12,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginTop: 24,
    marginBottom: 12,
  },
  entry: {
    flexDirection: "row",
    gap: 12,
  },
  // The dot, and the line down to the next entry.
  rail: {
    width: 12,
    alignItems: "center",
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
  },
  line: {
    width: 2,
    flex: 1,
    marginTop: 4,
  },
  entryContent: {
    flex: 1,
  },
  entryGap: {
    paddingBottom: 18,
  },
  entryTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "baseline",
    columnGap: 8,
  },
  entryTitle: {
    fontSize: 14,
    fontWeight: "700",
  },
  entryTime: {
    fontSize: 12,
  },
  entryBody: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 2,
  },
  note: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 6,
  },
  noteText: {
    fontSize: 13,
    lineHeight: 19,
  },
  footnote: {
    fontSize: 12,
    marginTop: 14,
  },
});
