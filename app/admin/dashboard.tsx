import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import DashboardStatusDonut from "../../components/DashboardStatusDonut";
import DashboardTrendChart from "../../components/DashboardTrendChart";
import { adminColors } from "../../constants/adminColors";
import { AGENCIES, type Agency } from "../../constants/agencies";
import { incidentLevelOf } from "../../constants/incidentLevels";
import { INCIDENT_STATUSES } from "../../constants/incidentStatus";
import { useAuth } from "../../contexts/AuthContext";
import { subscribeToAgencyIncidents } from "../../services/firestoreService";
import { buildTrendData } from "../../utils/incidentCharts";
import {
  formatReportTime,
  reportReference,
  reportStatusColor,
} from "../../utils/reportDisplay";
import { useColorScheme } from "../../utils/useColorScheme";

const TREND_DAYS = 14;
// How many of the newest reports the table lists.
const RECENT_COUNT = 8;

type FirestoreTime = { toDate: () => Date };

type DashboardIncident = {
  id: string;
  category?: string;
  situation?: string;
  description?: string;
  location?: string;
  status?: string;
  involvedAgency?: string;
  incidentLevel?: string | null;
  createdAt?: FirestoreTime;
  // Written when the report is sent and at each status change, so for a
  // resolved report it is when it was resolved.
  updatedAt?: FirestoreTime;
};

type StatusKey = "pending" | "in_progress" | "resolved";

const timeOf = (time?: FirestoreTime) => time?.toDate?.()?.getTime() ?? 0;

/** "14m", "3h 51m", "2d 4h". */
function formatDuration(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}

// Everything the dashboard shows, worked out from the agency's reports.
function summarize(incidents: DashboardIncident[]) {
  const counts: Record<StatusKey, number> = {
    pending: 0,
    in_progress: 0,
    resolved: 0,
  };
  incidents.forEach((incident) => {
    const status = (incident.status ?? "pending") as StatusKey;
    if (status in counts) counts[status] += 1;
  });

  const trend = buildTrendData(incidents, TREND_DAYS);
  const windowStart = new Date();
  windowStart.setHours(0, 0, 0, 0);
  windowStart.setDate(windowStart.getDate() - (TREND_DAYS - 1));
  const previousStart = new Date(windowStart);
  previousStart.setDate(previousStart.getDate() - TREND_DAYS);

  let current = 0;
  let previous = 0;
  const resolveTimes: number[] = [];
  incidents.forEach((incident) => {
    const created = timeOf(incident.createdAt);
    if (!created) return;
    if (created >= windowStart.getTime()) current += 1;
    else if (created >= previousStart.getTime()) previous += 1;
    const updated = timeOf(incident.updatedAt);
    if (incident.status === "resolved" && updated > created) {
      resolveTimes.push(updated - created);
    }
  });

  return {
    counts,
    total: incidents.length,
    trend,
    today: trend[trend.length - 1]?.value ?? 0,
    // Change against the 14 days before; null when there were none then.
    trendPercent:
      previous > 0 ? Math.round(((current - previous) / previous) * 100) : null,
    averageResolve:
      resolveTimes.length > 0
        ? resolveTimes.reduce((a, b) => a + b, 0) / resolveTimes.length
        : null,
    recent: [...incidents]
      .sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt))
      .slice(0, RECENT_COUNT),
  };
}

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  in_progress: "In Progress",
  resolved: "Resolved",
};

export default function AdminDashboard() {
  const isDark = useColorScheme() === "dark";
  const colors = adminColors(isDark);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, userRole } = useAuth();
  const [measuredWidth, setMeasuredWidth] = useState(0);

  const isSuperAdmin = userRole?.role === "super_admin";
  const agency = userRole?.agency;
  // Same scoping as the reports list: super admins see every agency, an
  // agency admin only their own, an admin with no agency nothing.
  const visibleAgencies = useMemo<readonly Agency[]>(
    () => (isSuperAdmin ? AGENCIES : agency ? [agency as Agency] : []),
    [isSuperAdmin, agency],
  );

  const [incidents, setIncidents] = useState<DashboardIncident[] | null>(null);
  const [failedAgencies, setFailedAgencies] = useState(0);

  // Live: Firestore sends the list again whenever one of these reports is
  // added, changes status or is deleted, so the numbers are always current.
  const ready = Boolean(user && userRole);
  useEffect(() => {
    if (!ready) return;
    return subscribeToAgencyIncidents(visibleAgencies, (docs, failed) => {
      setIncidents(docs as DashboardIncident[]);
      setFailedAgencies(failed);
    });
  }, [ready, visibleAgencies]);

  const summary = useMemo(() => summarize(incidents ?? []), [incidents]);
  const loading = incidents === null;

  // Laid out by the width the page actually has (the menu may take some),
  // measured: the web page is built ahead of time without a screen size, and
  // the first draw has to match it, so it starts as a phone.
  const width = measuredWidth || 360;
  const padding = width >= 700 ? 24 : 16;
  const inner = width - padding * 2;
  const wide = width >= 980;
  const asTable = width >= 760;

  const today = new Date();
  const longDate = today.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const range = summary.trend.length
    ? `${summary.trend[0].label} – ${summary.trend[summary.trend.length - 1].label}`
    : "";

  const openStatus = (status: string) =>
    router.push({ pathname: "/admin/incidents", params: { status } });

  const quickActions = [
    {
      key: "incidents",
      icon: "alert-circle-outline" as const,
      title: "View All Incidents",
      subtitle: loading
        ? "Loading..."
        : `${summary.total} total ${summary.total === 1 ? "case" : "cases"}`,
      link: "View list",
      onPress: () => router.push("/admin/incidents"),
    },
    {
      key: "map",
      icon: "map-outline" as const,
      title: "Incident Map",
      subtitle: "See reports on the map",
      link: "Open map",
      onPress: () => router.push("/admin/map"),
    },
    {
      key: "reports",
      icon: "document-text-outline" as const,
      title: "Reports",
      subtitle: "View analytics & exports",
      link: null,
      onPress: () => router.push("/admin/reports"),
    },
    ...(isSuperAdmin
      ? [
          {
            key: "users",
            icon: "people-outline" as const,
            title: "Manage Users",
            subtitle: "Admins and accounts",
            link: null,
            onPress: () => router.push("/admin/super-admin"),
          },
        ]
      : []),
  ];
  const columns =
    inner >= 1100 && quickActions.length > 3
      ? 4
      : inner >= 820
        ? 3
        : inner >= 520
          ? 2
          : 1;
  const actionWidth = (inner - 16 * (columns - 1)) / columns;

  const styles = StyleSheet.create({
    page: {
      flex: 1,
      backgroundColor: colors.page,
    },
    content: {
      padding,
      paddingBottom: insets.bottom + 32,
      gap: 20,
    },
    card: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 12,
      boxShadow: isDark ? undefined : "0px 1px 2px rgba(15, 23, 42, 0.05)",
    },
    welcome: {
      padding: 20,
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      alignItems: "flex-start",
      rowGap: 12,
      columnGap: 16,
    },
    welcomeText: {
      flexShrink: 1,
      flexBasis: 320,
      flexGrow: 1,
    },
    welcomeTitle: {
      fontSize: width >= 700 ? 24 : 20,
      fontWeight: "700",
      color: colors.text,
    },
    welcomeSub: {
      fontSize: 13,
      lineHeight: 19,
      color: colors.body,
      marginTop: 4,
    },
    chips: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginTop: 14,
    },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
      backgroundColor: colors.card,
    },
    chipText: {
      fontSize: 12,
      fontWeight: "600",
      color: colors.text,
    },
    dateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    dateText: {
      fontSize: 13,
      color: colors.body,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: "700",
      color: colors.text,
      marginBottom: -8,
    },
    actions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 16,
    },
    action: {
      width: actionWidth,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 14,
    },
    actionIcon: {
      width: 40,
      height: 40,
      borderRadius: 10,
      backgroundColor: colors.accentTint,
      alignItems: "center",
      justifyContent: "center",
    },
    actionText: {
      flex: 1,
    },
    actionTitle: {
      fontSize: 14,
      fontWeight: "700",
      color: colors.text,
    },
    actionSub: {
      fontSize: 12,
      color: colors.body,
      marginTop: 2,
    },
    actionLink: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    actionLinkText: {
      fontSize: 13,
      fontWeight: "600",
      color: colors.accent,
    },
    chartsRow: {
      flexDirection: wide ? "row" : "column",
      gap: 16,
    },
    chartCard: {
      padding: 20,
      flexGrow: wide ? 2 : 0,
      flexBasis: wide ? 0 : "auto",
    },
    statusCard: {
      padding: 20,
      flexGrow: wide ? 1 : 0,
      flexBasis: wide ? 0 : "auto",
      minWidth: wide ? 340 : undefined,
    },
    cardHead: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      alignItems: "flex-start",
      rowGap: 12,
      columnGap: 12,
      marginBottom: 16,
    },
    cardTitle: {
      fontSize: 13,
      fontWeight: "600",
      letterSpacing: 0.4,
      color: colors.text,
    },
    cardSub: {
      fontSize: 12,
      color: colors.body,
      marginTop: 4,
    },
    stats: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    stat: {
      minWidth: 92,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.soft,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    statLabel: {
      fontSize: 11,
      color: colors.muted,
    },
    statValue: {
      fontSize: 14,
      fontWeight: "700",
      color: colors.text,
      marginTop: 2,
    },
    statTrend: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginTop: 2,
    },
    centered: {
      height: 160,
      alignItems: "center",
      justifyContent: "center",
    },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      padding: 12,
      borderRadius: 10,
      backgroundColor: isDark ? "#3a1a1a" : "#fdecec",
    },
    bannerText: {
      flex: 1,
      fontSize: 13,
      color: isDark ? "#fca5a5" : "#b91c1c",
    },
    tableCard: {
      paddingTop: 18,
      paddingBottom: 8,
    },
    tableHead: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingHorizontal: 20,
      marginBottom: 12,
    },
    viewAll: {
      fontSize: 13,
      fontWeight: "600",
      color: colors.accent,
    },
    headerRow: {
      flexDirection: "row",
      backgroundColor: colors.soft,
      paddingHorizontal: 20,
      paddingVertical: 9,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    headerCell: {
      fontSize: 12,
      fontWeight: "700",
      color: colors.text,
      paddingRight: 12,
    },
    // Every column has the same gap on its right, so headings line up.
    cellBox: {
      paddingRight: 12,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 20,
      paddingVertical: 11,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    cell: {
      fontSize: 13,
      color: colors.text,
      paddingRight: 12,
    },
    mono: {
      fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
      fontSize: 12,
    },
    pill: {
      alignSelf: "flex-start",
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 3,
    },
    pillText: {
      color: "#fff",
      fontSize: 11,
      fontWeight: "700",
    },
    level: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    levelDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    listRow: {
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderTopWidth: 1,
      borderColor: colors.border,
      gap: 4,
    },
    listTop: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    listTitle: {
      flex: 1,
      fontSize: 14,
      fontWeight: "700",
      color: colors.text,
    },
    listMeta: {
      fontSize: 12,
      color: colors.body,
    },
    empty: {
      paddingHorizontal: 20,
      paddingVertical: 24,
      fontSize: 13,
      color: colors.muted,
    },
  });

  // The table's columns and how much of the width each takes.
  const COLUMNS = [
    { label: "Incident ID", flex: 1.2 },
    { label: "Type", flex: 1.6 },
    { label: "Date & Time", flex: 1.6 },
    { label: "Priority", flex: 0.9 },
    { label: "Location", flex: 2.2 },
    { label: "Status", flex: 1 },
  ];

  const statusPill = (status?: string) => (
    <View style={[styles.pill, { backgroundColor: reportStatusColor(status) }]}>
      <Text style={styles.pillText}>
        {STATUS_LABELS[status ?? "pending"] ?? "Pending"}
      </Text>
    </View>
  );

  const priority = (incident: DashboardIncident): ReactNode => {
    const level = incidentLevelOf(incident);
    if (!level)
      return <Text style={[styles.cell, { color: colors.muted }]}>—</Text>;
    const color = isDark ? level.darkColor : level.color;
    return (
      <View style={styles.level}>
        <View style={[styles.levelDot, { backgroundColor: color }]} />
        <Text
          style={[styles.cell, { color, fontWeight: "600", paddingRight: 0 }]}
        >
          {level.label}
        </Text>
      </View>
    );
  };

  const openIncident = (id: string) =>
    router.push({ pathname: "/admin/incident-detail", params: { id } });

  const title = (incident: DashboardIncident) =>
    incident.category || incident.situation || "Incident Report";
  const when = (incident: DashboardIncident) => {
    const date = incident.createdAt?.toDate?.();
    return date ? formatReportTime(date) : "Unknown date";
  };

  const trendPercent = summary.trendPercent;

  return (
    <View
      style={styles.page}
      onLayout={(event: LayoutChangeEvent) =>
        setMeasuredWidth(event.nativeEvent.layout.width)
      }
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {failedAgencies > 0 ? (
          <View style={styles.banner}>
            <Ionicons name="warning-outline" size={16} color="#ef4444" />
            <Text style={styles.bannerText}>
              Couldn&apos;t load {failedAgencies} of {visibleAgencies.length}{" "}
              agency inbox(es). Reopen this page to try again.
            </Text>
          </View>
        ) : null}

        {/* Welcome */}
        <View style={[styles.card, styles.welcome]}>
          <View style={styles.welcomeText}>
            <Text style={styles.welcomeTitle}>
              Welcome back, {userRole?.displayName || "Admin"}
            </Text>
            <Text style={styles.welcomeSub}>
              Here&apos;s an overview of today&apos;s incident activity
              {isSuperAdmin ? " across all agencies" : ""}.
              {/* Dates only once loaded: the pre-built web page has the day it
                  was built in it, and the first draw must match it. */}
              {loading ? "" : ` ${longDate}.`}
            </Text>
            <View style={styles.chips}>
              {INCIDENT_STATUSES.map((status) => (
                <Pressable
                  key={status.key}
                  style={({ pressed }) => [
                    styles.chip,
                    pressed && { opacity: 0.6 },
                  ]}
                  onPress={() => openStatus(status.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`${summary.counts[status.key as StatusKey]} ${status.label}. Open the list.`}
                >
                  {loading ? null : (
                    <Ionicons
                      name={status.icon}
                      size={14}
                      color={reportStatusColor(status.key)}
                    />
                  )}
                  <Text style={styles.chipText}>
                    {loading
                      ? ""
                      : `${summary.counts[status.key as StatusKey]} `}
                    {status.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          {width >= 700 && !loading ? (
            <View style={styles.dateRow}>
              <Ionicons name="calendar-outline" size={16} color={colors.body} />
              <Text style={styles.dateText}>{longDate}</Text>
            </View>
          ) : null}
        </View>

        {/* Quick actions */}
        <Text style={styles.sectionTitle}>Quick Actions</Text>
        <View style={styles.actions}>
          {quickActions.map((action) => (
            <TouchableOpacity
              key={action.key}
              style={[styles.card, styles.action]}
              activeOpacity={0.7}
              onPress={action.onPress}
              accessibilityRole="button"
              accessibilityLabel={`${action.title}. ${action.subtitle}`}
            >
              <View style={styles.actionIcon}>
                {loading ? null : (
                  <Ionicons
                    name={action.icon}
                    size={20}
                    color={colors.accent}
                  />
                )}
              </View>
              <View style={styles.actionText}>
                <Text style={styles.actionTitle} numberOfLines={1}>
                  {action.title}
                </Text>
                <Text style={styles.actionSub} numberOfLines={1}>
                  {action.subtitle}
                </Text>
              </View>
              {loading ? null : action.link ? (
                <View style={styles.actionLink}>
                  <Text style={styles.actionLinkText}>{action.link}</Text>
                  <Ionicons
                    name="arrow-forward"
                    size={15}
                    color={colors.accent}
                  />
                </View>
              ) : (
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.muted}
                />
              )}
            </TouchableOpacity>
          ))}
        </View>

        {/* Charts */}
        <View style={styles.chartsRow}>
          <View style={[styles.card, styles.chartCard]}>
            <View style={styles.cardHead}>
              <View>
                <Text style={styles.cardTitle}>
                  INCIDENTS OVER LAST {TREND_DAYS} DAYS
                </Text>
                <Text style={styles.cardSub}>{loading ? " " : range}</Text>
              </View>
              {loading ? null : (
                <View style={styles.stats}>
                  <View style={styles.stat}>
                    <Text style={styles.statValue}>{summary.today}</Text>
                    <Text style={styles.statLabel}>Incidents Today</Text>
                  </View>
                  <View style={styles.stat}>
                    <Text style={styles.statLabel}>
                      {TREND_DAYS}-Day Trend:
                    </Text>
                    <View style={styles.statTrend}>
                      {trendPercent !== null && trendPercent !== 0 ? (
                        <Ionicons
                          name={
                            trendPercent < 0 ? "trending-down" : "trending-up"
                          }
                          size={14}
                          color={trendPercent < 0 ? colors.down : colors.up}
                        />
                      ) : null}
                      <Text
                        style={[
                          styles.statValue,
                          { marginTop: 0 },
                          trendPercent !== null &&
                            trendPercent !== 0 && {
                              color: trendPercent < 0 ? colors.down : colors.up,
                            },
                        ]}
                      >
                        {trendPercent === null
                          ? "—"
                          : `${trendPercent > 0 ? "+" : ""}${trendPercent}%`}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.stat}>
                    <Text style={styles.statLabel}>Avg. resolve time:</Text>
                    <Text style={styles.statValue}>
                      {summary.averageResolve === null
                        ? "—"
                        : formatDuration(summary.averageResolve)}
                    </Text>
                  </View>
                </View>
              )}
            </View>
            {loading ? (
              <View style={styles.centered}>
                <ActivityIndicator size="small" color={colors.accent} />
              </View>
            ) : (
              <DashboardTrendChart data={summary.trend} isDark={isDark} />
            )}
          </View>

          <View style={[styles.card, styles.statusCard]}>
            <Text style={[styles.cardTitle, { marginBottom: 18 }]}>
              INCIDENTS BY STATUS
            </Text>
            {loading ? (
              <View style={styles.centered}>
                <ActivityIndicator size="small" color={colors.accent} />
              </View>
            ) : (
              <DashboardStatusDonut
                isDark={isDark}
                onSelect={openStatus}
                data={INCIDENT_STATUSES.map((status) => ({
                  key: status.key,
                  label: status.label,
                  value: summary.counts[status.key as StatusKey],
                  color: reportStatusColor(status.key),
                }))}
              />
            )}
          </View>
        </View>

        {/* Recent incidents */}
        <View style={[styles.card, styles.tableCard]}>
          <View style={styles.tableHead}>
            <Text style={styles.cardTitle}>RECENT INCIDENTS</Text>
            <TouchableOpacity
              onPress={() => router.push("/admin/incidents")}
              accessibilityRole="button"
              hitSlop={8}
            >
              <Text style={styles.viewAll}>View all</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.centered}>
              <ActivityIndicator size="small" color={colors.accent} />
            </View>
          ) : summary.recent.length === 0 ? (
            <Text style={styles.empty}>No incident reports yet.</Text>
          ) : asTable ? (
            <>
              <View style={styles.headerRow}>
                {COLUMNS.map((column) => (
                  <Text
                    key={column.label}
                    style={[styles.headerCell, { flex: column.flex }]}
                  >
                    {column.label}
                  </Text>
                ))}
              </View>
              {summary.recent.map((incident) => (
                <Pressable
                  key={incident.id}
                  onPress={() => openIncident(incident.id)}
                  style={({
                    pressed,
                    hovered,
                  }: {
                    pressed: boolean;
                    hovered?: boolean;
                  }) => [
                    styles.row,
                    (pressed || hovered) && { backgroundColor: colors.soft },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`${title(incident)}, ${STATUS_LABELS[incident.status ?? "pending"]}. Open the report.`}
                >
                  <Text
                    style={[
                      styles.cell,
                      styles.mono,
                      { flex: COLUMNS[0].flex },
                    ]}
                    numberOfLines={1}
                  >
                    #{reportReference(incident.id)}
                  </Text>
                  <Text
                    style={[styles.cell, { flex: COLUMNS[1].flex }]}
                    numberOfLines={1}
                  >
                    {title(incident)}
                  </Text>
                  <Text
                    style={[styles.cell, { flex: COLUMNS[2].flex }]}
                    numberOfLines={1}
                  >
                    {when(incident)}
                  </Text>
                  <View style={[styles.cellBox, { flex: COLUMNS[3].flex }]}>
                    {priority(incident)}
                  </View>
                  <Text
                    style={[styles.cell, { flex: COLUMNS[4].flex }]}
                    numberOfLines={1}
                  >
                    {incident.location || "Not provided"}
                  </Text>
                  <View style={[styles.cellBox, { flex: COLUMNS[5].flex }]}>
                    {statusPill(incident.status)}
                  </View>
                </Pressable>
              ))}
            </>
          ) : (
            summary.recent.map((incident) => (
              <Pressable
                key={incident.id}
                onPress={() => openIncident(incident.id)}
                style={({ pressed }) => [
                  styles.listRow,
                  pressed && { backgroundColor: colors.soft },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${title(incident)}, ${STATUS_LABELS[incident.status ?? "pending"]}. Open the report.`}
              >
                <View style={styles.listTop}>
                  <Text style={styles.listTitle} numberOfLines={1}>
                    {title(incident)}
                  </Text>
                  {statusPill(incident.status)}
                </View>
                <Text style={styles.listMeta} numberOfLines={1}>
                  #{reportReference(incident.id)} · {when(incident)}
                  {incidentLevelOf(incident)
                    ? ` · ${incidentLevelOf(incident)?.label} priority`
                    : ""}
                </Text>
                <Text style={styles.listMeta} numberOfLines={1}>
                  {incident.location || "Location not provided"}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}
