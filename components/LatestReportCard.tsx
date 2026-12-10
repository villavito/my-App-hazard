import { Ionicons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { agencyColor, agencyName } from "../constants/agencies";
import { dashboardColors } from "../constants/dashboardColors";
import {
  formatReportTime,
  OPEN_COLOR,
  RESOLVED_COLOR,
  type ReportSummary,
  reportReference,
  reportResolvedAt,
  reportStatusColor,
  reportStatusLabel,
  reportTitle,
} from "../utils/reportDisplay";

export type LatestReportState =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      latest: ReportSummary | null;
      total: number;
      // How many of `total` are resolved; the rest are still open.
      resolved: number;
    };

type Props = {
  state: LatestReportState;
  isDark: boolean;
  onOpenReports: () => void;
  onOpenTimeline: (reportId: string) => void;
};

// Keeps "Nov 28, 1:15 AM" on one line, so a narrow screen breaks the line
// between the submitted and resolved times instead of inside one.
const keepTogether = (text: string) => text.replace(/\s/g, " ");

// The Home screen's "My latest report" card: the reporter's newest report,
// its status and reference, a link to its timeline, and a footer that opens
// the Reports tab.
export function LatestReportCard({
  state,
  isDark,
  onOpenReports,
  onOpenTimeline,
}: Props) {
  const colors = dashboardColors(isDark);
  const plainCard = [
    styles.card,
    styles.padded,
    { backgroundColor: colors.card, borderColor: colors.border },
  ];

  if (state.status === "loading") {
    return (
      <View style={[plainCard, styles.loading]}>
        <ActivityIndicator size="small" color={colors.accent} />
      </View>
    );
  }

  if (state.status === "error") {
    return (
      <View style={plainCard}>
        <Text style={[styles.metaText, { color: colors.muted }]}>
          Couldn&apos;t load your latest report. Pull down to try again.
        </Text>
      </View>
    );
  }

  const report = state.latest;
  if (!report) {
    return (
      <View style={[plainCard, styles.emptyRow]}>
        <Ionicons
          name="document-text-outline"
          size={30}
          color={isDark ? "#555" : "#bbb"}
        />
        <View style={styles.flex}>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            No reports yet
          </Text>
          <Text style={[styles.metaText, { color: colors.muted }]}>
            Tap the + button below to report an incident.
          </Text>
        </View>
      </View>
    );
  }

  const title = reportTitle(report);
  const open = state.total - state.resolved;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.raisedBorder },
        !isDark && styles.raised,
      ]}
    >
      <View style={styles.padded}>
        <ReportOverview report={report} isDark={isDark} />

        <View style={[styles.divider, { backgroundColor: colors.divider }]} />

        <View style={styles.unitRow}>
          {report.involvedAgency ? (
            <Text style={[styles.unitText, { color: colors.muted }]}>
              Assigned Unit: {agencyName(report.involvedAgency)}
            </Text>
          ) : null}
          <TouchableOpacity
            onPress={() => onOpenTimeline(report.id)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`View timeline and notes for ${title}`}
          >
            <Text style={[styles.link, { color: colors.accentText }]}>
              {"View timeline & notes"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <TouchableOpacity
        style={[
          styles.footer,
          { backgroundColor: colors.footer, borderTopColor: colors.border },
        ]}
        activeOpacity={0.7}
        onPress={onOpenReports}
        accessibilityRole="button"
        accessibilityLabel={
          state.total > 1
            ? `See all ${state.total} reports: ${open} open, ${state.resolved} resolved`
            : "See my reports"
        }
      >
        <Text style={styles.flex}>
          <Text style={[styles.footerLink, { color: colors.accentText }]}>
            {state.total > 1 ? `See all ${state.total} reports` : "See my reports"}
          </Text>
          {state.total > 1 ? (
            <Text style={[styles.footerCounts, { color: colors.muted }]}>
              {"  "}({open} Open · {state.resolved} Resolved)
            </Text>
          ) : null}
        </Text>
        <Ionicons name="chevron-forward" size={16} color={colors.accentText} />
      </TouchableOpacity>
    </View>
  );
}

type OverviewProps = { report: ReportSummary; isDark: boolean };

// A report's title and reference, its agency and status, and when and where
// it was made: the top of the Home card and of the report's timeline page.
export function ReportOverview({ report, isDark }: OverviewProps) {
  const colors = dashboardColors(isDark);
  const submittedAt = report.createdAt?.toDate?.();
  const resolvedAt = reportResolvedAt(report);
  const when = [
    submittedAt && keepTogether(`Submitted ${formatReportTime(submittedAt)}`),
    resolvedAt && keepTogether(`Resolved ${formatReportTime(resolvedAt)}`),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
            {reportTitle(report)}
          </Text>
          <View style={[styles.reference, { backgroundColor: colors.chip }]}>
            <Text style={[styles.referenceText, { color: colors.muted }]}>
              #{reportReference(report.id)}
            </Text>
          </View>
        </View>
        <View style={styles.badges}>
          {report.involvedAgency ? (
            <View
              style={[
                styles.pill,
                { backgroundColor: agencyColor(report.involvedAgency) },
              ]}
            >
              <Text style={styles.pillText}>{report.involvedAgency}</Text>
            </View>
          ) : null}
          <View
            style={[
              styles.pill,
              { backgroundColor: reportStatusColor(report.status) },
            ]}
          >
            <Text style={[styles.pillText, styles.upper]}>
              {reportStatusLabel(report.status)}
            </Text>
          </View>
        </View>
      </View>

      {when ? (
        <View style={styles.metaRow}>
          <Ionicons
            name="time-outline"
            size={15}
            color={colors.label}
            style={styles.metaIcon}
          />
          <Text style={[styles.metaText, styles.flex, { color: colors.body }]}>
            {when}
          </Text>
        </View>
      ) : null}
      <View style={styles.metaRow}>
        <Ionicons
          name="location-outline"
          size={15}
          color={colors.label}
          style={styles.metaIcon}
        />
        <Text
          style={[styles.metaText, styles.flex, { color: colors.body }]}
          numberOfLines={2}
        >
          {report.location || "Location not provided"}
        </Text>
      </View>
    </>
  );
}

type CountsProps = { open: number; resolved: number; isDark: boolean };

// "● 1 Open · ● 6 Resolved", beside the Home screen's "MY LATEST REPORT".
export function ReportCountsPill({ open, resolved, isDark }: CountsProps) {
  const colors = dashboardColors(isDark);
  return (
    <View
      style={[
        styles.counts,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
      accessible
      accessibilityLabel={`${open} open, ${resolved} resolved`}
    >
      <View style={[styles.dot, { backgroundColor: OPEN_COLOR }]} />
      <Text style={[styles.countsText, { color: colors.body }]}>{open} Open</Text>
      <Text style={[styles.countsText, { color: colors.label }]}>·</Text>
      <View style={[styles.dot, { backgroundColor: RESOLVED_COLOR }]} />
      <Text style={[styles.countsText, { color: colors.body }]}>
        {resolved} Resolved
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
  },
  raised: {
    boxShadow: "0px 3px 8px rgba(15, 23, 42, 0.08)",
  },
  padded: {
    padding: 16,
  },
  loading: {
    alignItems: "center",
    paddingVertical: 24,
  },
  emptyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  flex: {
    flex: 1,
  },
  // The badges move under the title when beside it the title would get too
  // narrow for its words.
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    columnGap: 10,
    rowGap: 8,
    marginBottom: 10,
  },
  // The reference moves under the title when they don't fit side by side.
  titleRow: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 140,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 8,
    rowGap: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: "700",
    flexShrink: 1,
  },
  reference: {
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  referenceText: {
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    fontSize: 11,
    fontWeight: "600",
  },
  badges: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 1,
  },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  pillText: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "700",
  },
  upper: {
    textTransform: "uppercase",
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginTop: 6,
  },
  // Level with the first line of text beside it.
  metaIcon: {
    marginTop: 2,
  },
  metaText: {
    fontSize: 13,
    lineHeight: 19,
  },
  divider: {
    height: 1,
    marginTop: 14,
    marginBottom: 12,
  },
  // The link moves under the assigned unit when they don't fit side by side.
  unitRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 12,
    rowGap: 6,
  },
  unitText: {
    fontSize: 12,
    flexShrink: 1,
  },
  link: {
    fontSize: 12,
    fontWeight: "600",
  },
  // The card's border is 1px inside its 16px corners.
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderBottomLeftRadius: 15,
    borderBottomRightRadius: 15,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  footerLink: {
    fontSize: 13,
    fontWeight: "700",
  },
  footerCounts: {
    fontSize: 12,
  },
  counts: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  countsText: {
    fontSize: 11,
    fontWeight: "500",
  },
});
