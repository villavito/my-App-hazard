import { Ionicons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { agencyColor } from "../constants/agencies";
import {
  type ReportSummary,
  reportStatusColor,
  reportStatusLabel,
  reportTitle,
} from "../utils/reportDisplay";

export type LatestReportState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; latest: ReportSummary | null; total: number };

// "Nov 25, 3:10 PM" (with the year when it isn't this year).
function formatSubmitted(createdAt?: { toDate: () => Date }) {
  if (!createdAt?.toDate) return null;
  const date = createdAt.toDate();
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

type Props = {
  state: LatestReportState;
  isDark: boolean;
  onOpenReports: () => void;
};

// The Home screen's "My latest report" card: the reporter's newest report and
// its status. Tapping it opens the Reports tab, where it is listed first.
export function LatestReportCard({ state, isDark, onOpenReports }: Props) {
  const textColor = isDark ? "#fff" : "#000";
  const mutedColor = isDark ? "#888" : "#666";
  const cardStyle = [
    styles.card,
    { backgroundColor: isDark ? "#1a1a1a" : "#fff" },
  ];

  if (state.status === "loading") {
    return (
      <View style={[cardStyle, styles.loading]}>
        <ActivityIndicator size="small" color="#007AFF" />
      </View>
    );
  }

  if (state.status === "error") {
    return (
      <View style={cardStyle}>
        <Text style={[styles.meta, { color: mutedColor }]}>
          Couldn&apos;t load your latest report. Pull down to try again.
        </Text>
      </View>
    );
  }

  const report = state.latest;
  if (!report) {
    return (
      <View style={[cardStyle, styles.emptyRow]}>
        <Ionicons
          name="document-text-outline"
          size={30}
          color={isDark ? "#555" : "#bbb"}
        />
        <View style={styles.flex}>
          <Text style={[styles.title, { color: textColor }]}>
            No reports yet
          </Text>
          <Text style={[styles.meta, { color: mutedColor }]}>
            Tap the + button below to report an incident.
          </Text>
        </View>
      </View>
    );
  }

  const title = reportTitle(report);
  const statusLabel = reportStatusLabel(report.status);
  const submitted = formatSubmitted(report.createdAt);

  return (
    <TouchableOpacity
      style={cardStyle}
      activeOpacity={0.7}
      onPress={onOpenReports}
      accessibilityRole="button"
      accessibilityLabel={`Latest report: ${title}, ${statusLabel}. Open my reports.`}
    >
      <View style={styles.header}>
        <Text
          style={[styles.title, styles.flex, { color: textColor }]}
          numberOfLines={2}
        >
          {title}
        </Text>
        <View style={styles.badges}>
          {report.involvedAgency ? (
            <View
              style={[
                styles.tag,
                { backgroundColor: agencyColor(report.involvedAgency) },
              ]}
            >
              <Text style={styles.tagText}>{report.involvedAgency}</Text>
            </View>
          ) : null}
          <View
            style={[
              styles.tag,
              { backgroundColor: reportStatusColor(report.status) },
            ]}
          >
            <Text style={[styles.tagText, styles.upper]}>{statusLabel}</Text>
          </View>
        </View>
      </View>
      {submitted ? (
        <Text style={[styles.meta, { color: mutedColor }]}>
          Submitted {submitted}
        </Text>
      ) : null}
      <Text style={[styles.meta, { color: mutedColor }]} numberOfLines={1}>
        Location: {report.location || "Not provided"}
      </Text>
      <View
        style={[
          styles.footer,
          { borderTopColor: isDark ? "#2a2a2a" : "#eee" },
        ]}
      >
        <Text style={styles.footerText}>
          {state.total > 1 ? `See all ${state.total} reports` : "See my reports"}
        </Text>
        <Ionicons name="chevron-forward" size={16} color="#007AFF" />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 14,
    boxShadow: "0px 1px 3px rgba(0, 0, 0, 0.1)",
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
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 6,
  },
  title: {
    fontSize: 15,
    fontWeight: "700",
  },
  badges: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  tagText: {
    color: "#fff",
    fontSize: 10,
    fontWeight: "700",
  },
  upper: {
    textTransform: "uppercase",
  },
  meta: {
    fontSize: 13,
    marginTop: 2,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    marginTop: 12,
    paddingTop: 10,
  },
  footerText: {
    color: "#007AFF",
    fontSize: 14,
    fontWeight: "600",
  },
});
