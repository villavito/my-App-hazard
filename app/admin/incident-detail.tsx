import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { type ReactNode, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { IncidentLevelBadge } from "../../components/IncidentLevelBadge";
import { IncidentVideoPlayer } from "../../components/IncidentVideoPlayer";
import { LocationMap } from "../../components/LocationMap";
import {
  StatusChangeDialog,
  type StatusChoice,
  type StatusSaveResult,
} from "../../components/StatusChangeDialog";
import { adminColors } from "../../constants/adminColors";
import { agencyColor, agencyName } from "../../constants/agencies";
import { incidentLevelOf } from "../../constants/incidentLevels";
import { injuryLabel } from "../../constants/injuryLevels";
import { useAuth } from "../../contexts/AuthContext";
import {
  addIncidentComment,
  getIncidentById,
  getReporterProfile,
  type ReporterProfile,
  updateIncidentStatus,
} from "../../services/firestoreService";
import { showAlert } from "../../utils/crossPlatformAlert";
import {
  formatCoordinates,
  formatDistance,
  isCoordinatesText,
  lookupAddress,
  reportCoordinates,
} from "../../utils/location";
import {
  formatReportTime,
  reportReference,
  reportStatusColor,
} from "../../utils/reportDisplay";
import { isStoredVideoUrl } from "../../utils/videoStore";
import { useColorScheme } from "../../utils/useColorScheme";


// A report saved before video upload was restored (or one that never
// reached the backend) can have a file:// path that only ever existed on
// the reporting phone. Passing that into useVideoPlayer() can throw
// synchronously trying to open a path that doesn't exist on this device at
// all, so only ever hand it a fetchable URL - or a video stored in Firestore.
function isPlayableVideoUrl(uri: string): boolean {
  return (
    uri.startsWith("http://") ||
    uri.startsWith("https://") ||
    isStoredVideoUrl(uri)
  );
}

type Incident = {
  id: string;
  userId?: string;
  userEmail?: string;
  situation?: string;
  description?: string;
  injuryLevel?: string;
  incidentLevel?: string | null;
  category?: string;
  location?: string;
  status?: string;
  agency?: string;
  involvedAgency?: string;
  videoUrl?: string;
  latitude?: number;
  longitude?: number;
  coordinates?: { latitude: number; longitude: number } | null;
  /** Meters the reporter's position may be off by (newer reports only). */
  locationAccuracy?: number | null;
  /** "adjusted" when the reporter moved the pin by hand. */
  locationSource?: string | null;
  createdAt?: { toDate: () => Date; seconds: number };
  // Written when the report is sent and at each status change.
  updatedAt?: { toDate: () => Date };
};

// Space between the cards.
const GAP = 16;

export default function IncidentDetailScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { loading: authLoading } = useAuth();

  const [incident, setIncident] = useState<Incident | null>(null);
  const [loading, setLoading] = useState(true);
  const [comment, setComment] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const colors = adminColors(isDark);
  // Measured rather than read from the window: the web page is built ahead
  // of time without a screen size, and the first draw has to match it.
  const [pageWidth, setPageWidth] = useState(0);

  const playableVideoUrl =
    incident?.videoUrl && isPlayableVideoUrl(incident.videoUrl)
      ? incident.videoUrl
      : null;
  useEffect(() => {
    // After a browser refresh the sign-in is still being restored, and
    // Firestore's rules refuse the read until it is - so wait for it.
    if (id && !authLoading) {
      loadIncident();
    }
  }, [id, authLoading]);

  const loadIncident = async () => {
    setLoading(true);
    const result = await getIncidentById(id);
    if (result.success && result.data) {
      setIncident(result.data as Incident);
    }
    setLoading(false);
  };

  // Reports sent from the web before it could look up addresses saved only
  // "lat, lng" as their location, so find the address to show instead.
  const coords = incident ? reportCoordinates(incident) : null;
  const latitude = coords?.latitude;
  const longitude = coords?.longitude;
  const needsAddress = Boolean(coords && isCoordinatesText(incident?.location));
  const [foundAddress, setFoundAddress] = useState<{
    key: string;
    address: string | null;
  } | null>(null);
  const pointKey = `${latitude},${longitude}`;
  useEffect(() => {
    if (!needsAddress || latitude == null || longitude == null) return;
    let cancelled = false;
    lookupAddress({ latitude, longitude }).then((address) => {
      if (!cancelled) {
        setFoundAddress({ key: `${latitude},${longitude}`, address });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [needsAddress, latitude, longitude]);
  const addressForPoint =
    foundAddress?.key === pointKey ? foundAddress.address : null;

  // The reporter's name and phone come from their profile.
  const reporterId = incident?.userId;
  const [reporter, setReporter] = useState<{
    uid: string;
    profile: ReporterProfile | null;
  } | null>(null);
  useEffect(() => {
    if (!reporterId) return;
    let cancelled = false;
    getReporterProfile(reporterId).then((profile) => {
      if (!cancelled) setReporter({ uid: reporterId, profile });
    });
    return () => {
      cancelled = true;
    };
  }, [reporterId]);
  const reporterProfile =
    reporter && reporter.uid === reporterId ? reporter.profile : null;

  const [updatingStatus, setUpdatingStatus] = useState(false);

  // The status the admin tapped, asked about in a pop-up in the middle of
  // the screen before it's saved.
  const [statusTarget, setStatusTarget] = useState<StatusChoice | null>(null);
  // A slow save can outlive the pop-up; its result is then shown on its own.
  const statusDialogOpen = useRef(false);
  const closeStatusDialog = () => {
    statusDialogOpen.current = false;
    setStatusTarget(null);
  };

  const handleStatusUpdate = (newStatus: string) => {
    if (!incident || updatingStatus) return;
    const option = STATUS_OPTIONS.find((o) => o.key === newStatus);
    if (!option) return;
    statusDialogOpen.current = true;
    setStatusTarget(option);
  };

  const saveStatus = async (): Promise<StatusSaveResult> => {
    if (!incident || !statusTarget) return "failed";
    const incidentId = incident.id;
    const newStatus = statusTarget.key;
    setUpdatingStatus(true);
    const result = await updateIncidentStatus(incidentId, newStatus);
    setUpdatingStatus(false);
    if (!result.success) {
      if (!statusDialogOpen.current) {
        showAlert(
          "Couldn't update status",
          "Nothing was changed. Check your internet connection and try again.",
        );
      }
      return "failed";
    }
    // Show the new status right away instead of reloading the whole page
    // behind a spinner.
    setIncident((prev) =>
      prev && prev.id === incidentId
        ? { ...prev, status: newStatus, updatedAt: { toDate: () => new Date() } }
        : prev,
    );
    if (result.notified !== false) return "saved";
    if (!statusDialogOpen.current) {
      showAlert("Status updated", "The reporter couldn't be notified.");
    }
    return "saved-not-notified";
  };

  const handleComment = async () => {
    if (!comment.trim() || !incident) return;

    setPostingComment(true);
    const result = await addIncidentComment(incident.id, comment.trim());
    setPostingComment(false);

    if (result.success) {
      showAlert("Sent", "The reporter has been notified.");
      setComment("");
    } else {
      showAlert("Error", "Failed to send the comment. Please try again.");
    }
  };

  // Injury levels as tinted tags, worst in red. Matched on the first word, so
  // "Minor (First Aid)" etc. get the same colours as older plain "minor".
  const getInjuryBadge = (level?: string) => {
    switch (level?.toLowerCase().split(/[\s(]/)[0]) {
      case "dead":
      case "fatality":
      case "critical":
      case "serious":
      case "severe":
        return { bg: "#ef44441f", text: isDark ? "#f87171" : "#dc2626", label: level };
      case "moderate":
        return { bg: "#f59e0b1f", text: isDark ? "#fbbf24" : "#b45309", label: level };
      case "minor":
      case "mild":
        return { bg: "#eab3081f", text: isDark ? "#facc15" : "#a16207", label: level };
      case "unknown":
        return { bg: "#8E8E9330", text: isDark ? "#aeaeb2" : "#636366", label: level };
      default:
        return {
          bg: "#10b9811f",
          text: isDark ? "#34d399" : "#047857",
          label: level || "Not specified",
        };
    }
  };

  const STATUS_OPTIONS = [
    {
      key: "pending",
      label: "Pending",
      hint: "Not acted on yet",
      icon: "time-outline" as const,
      color: reportStatusColor("pending"),
    },
    {
      key: "in_progress",
      label: "In Progress",
      hint: "Being handled now",
      icon: "refresh-outline" as const,
      color: reportStatusColor("in_progress"),
    },
    {
      key: "resolved",
      label: "Resolved",
      hint: "Handled and closed",
      icon: "checkmark-circle-outline" as const,
      color: reportStatusColor("resolved"),
    },
  ];

  // Two columns on a wide screen (video and details on the left; status,
  // map and message on the right), one on a phone.
  const width = pageWidth || 360;
  const pad = width >= 700 ? 24 : 16;
  const inner = width - pad * 2;
  const twoColumns = inner >= 1000;
  const mainWidth = twoColumns ? (inner - GAP) * 0.6 : inner;
  const detailColumns = mainWidth - 40 >= 480 ? 2 : 1;

  const styles = StyleSheet.create({
    page: {
      flex: 1,
      backgroundColor: colors.page,
    },
    centered: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 32,
      gap: 12,
    },
    notFound: {
      fontSize: 16,
      color: colors.muted,
    },
    linkButton: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: colors.accentTint,
    },
    linkButtonText: {
      color: colors.accent,
      fontWeight: "700",
    },
    scroll: {
      padding: pad,
      paddingBottom: 40,
      gap: GAP,
    },
    pageHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    backButton: {
      width: 38,
      height: 38,
      borderRadius: 19,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      alignItems: "center",
      justifyContent: "center",
    },
    pageTitle: {
      fontSize: 20,
      fontWeight: "700",
      color: colors.text,
    },
    pageSub: {
      fontSize: 12,
      color: colors.muted,
      marginTop: 1,
    },
    card: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 12,
      overflow: "hidden",
      boxShadow: isDark ? undefined : "0px 1px 2px rgba(15, 23, 42, 0.05)",
    },
    padded: {
      padding: 20,
    },
    summaryTop: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "flex-start",
      gap: 14,
    },
    summaryIcon: {
      width: 44,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.accentTint,
      alignItems: "center",
      justifyContent: "center",
    },
    summaryText: {
      flex: 1,
      minWidth: 200,
      gap: 8,
    },
    summaryTitle: {
      fontSize: width >= 700 ? 24 : 20,
      fontWeight: "700",
      color: colors.text,
    },
    tags: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 6,
    },
    reference: {
      borderRadius: 5,
      paddingHorizontal: 6,
      paddingVertical: 2,
      backgroundColor: colors.soft,
      borderWidth: 1,
      borderColor: colors.border,
    },
    referenceText: {
      fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
      fontSize: 12,
      fontWeight: "600",
      color: colors.muted,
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
    bigPill: {
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    bigPillText: {
      color: "#fff",
      fontSize: 13,
      fontWeight: "700",
    },
    tag: {
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    tagText: {
      fontSize: 11,
      fontWeight: "700",
    },
    summaryMeta: {
      fontSize: 13,
      color: colors.body,
    },
    description: {
      marginTop: 16,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      fontSize: 14,
      lineHeight: 21,
      color: colors.body,
    },
    columns: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: GAP,
    },
    mainColumn: {
      flexGrow: 3,
      flexBasis: 0,
      gap: GAP,
    },
    sideColumn: {
      flexGrow: 2,
      flexBasis: 0,
      gap: GAP,
    },
    stack: {
      gap: GAP,
    },
    cardHead: {
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 12,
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
    video: {
      width: "100%",
      aspectRatio: 16 / 9,
      backgroundColor: "#000",
    },
    noVideo: {
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: colors.soft,
    },
    noVideoText: {
      fontSize: 13,
      color: colors.muted,
    },
    details: {
      flexDirection: "row",
      flexWrap: "wrap",
      rowGap: 18,
      marginTop: 16,
    },
    detailItem: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10,
      paddingRight: 12,
    },
    detailIcon: {
      width: 30,
      height: 30,
      borderRadius: 8,
      backgroundColor: colors.accentTint,
      alignItems: "center",
      justifyContent: "center",
    },
    detailLabel: {
      fontSize: 12,
      color: colors.muted,
    },
    detailValue: {
      fontSize: 14,
      fontWeight: "600",
      color: colors.text,
      marginTop: 2,
    },
    detailSub: {
      fontSize: 13,
      color: colors.body,
      marginTop: 1,
    },
    phoneLink: {
      color: colors.accent,
      fontWeight: "600",
    },
    statusList: {
      gap: 10,
      marginTop: 14,
    },
    statusOption: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    statusIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
    },
    statusLabel: {
      fontSize: 14,
      fontWeight: "700",
      color: colors.text,
    },
    statusHint: {
      fontSize: 12,
      color: colors.muted,
      marginTop: 1,
    },
    currentChip: {
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 3,
    },
    currentChipText: {
      color: "#fff",
      fontSize: 11,
      fontWeight: "700",
    },
    locationRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      marginTop: 12,
    },
    locationText: {
      flex: 1,
      fontSize: 14,
      fontWeight: "600",
      lineHeight: 20,
      color: colors.text,
    },
    map: {
      marginTop: 12,
    },
    mapCaption: {
      fontSize: 12,
      color: colors.muted,
      marginTop: 8,
    },
    noMap: {
      fontSize: 13,
      color: colors.muted,
      marginTop: 8,
    },
    messageInput: {
      marginTop: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.soft,
      borderRadius: 10,
      padding: 12,
      fontSize: 14,
      color: colors.text,
      minHeight: 96,
      textAlignVertical: "top",
      ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
    },
    sendButton: {
      marginTop: 10,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: colors.accent,
      paddingVertical: 12,
      borderRadius: 10,
    },
    sendButtonText: {
      color: isDark ? "#0a0a0f" : "#fff",
      fontSize: 14,
      fontWeight: "700",
    },
  });

  if (loading) {
    return (
      <View
        style={styles.page}
        onLayout={(event) => setPageWidth(event.nativeEvent.layout.width)}
      >
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      </View>
    );
  }

  // Back to wherever the admin came from, or to the list when the page was
  // opened straight from a link.
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/admin/incidents");
  };

  if (!incident) {
    return (
      <View style={styles.page}>
        <View style={styles.centered}>
          <Ionicons name="document-text-outline" size={56} color={colors.muted} />
          <Text style={styles.notFound}>Incident not found</Text>
          <TouchableOpacity style={styles.linkButton} onPress={goBack}>
            <Text style={styles.linkButtonText}>Back to reports</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const injuryBadge = getInjuryBadge(injuryLabel(incident.injuryLevel));
  const incidentLevel = incidentLevelOf(incident);
  const currentStatus = incident.status || "pending";
  const currentStatusLabel =
    STATUS_OPTIONS.find((o) => o.key === currentStatus)?.label ?? "Pending";
  const locationText =
    (needsAddress && addressForPoint) || incident.location || "Not provided";
  const title = incident.category || incident.situation || "Incident Report";
  const reference = reportReference(incident.id);
  const agency = incident.involvedAgency || incident.agency;
  const submitted = incident.createdAt?.toDate?.();
  const reporterName = reporterProfile?.name || incident.userEmail || "Anonymous";
  // When the status last changed: only status changes write it after the
  // report is sent.
  const created = submitted?.getTime() ?? 0;
  const changed = incident.updatedAt?.toDate?.();
  const statusChangedAt =
    currentStatus !== "pending" && changed && changed.getTime() > created + 1000
      ? changed
      : null;

  const detail = (
    icon: keyof typeof Ionicons.glyphMap,
    label: string,
    value: ReactNode,
  ) => (
    <View
      style={[styles.detailItem, { width: detailColumns === 2 ? "50%" : "100%" }]}
    >
      <View style={styles.detailIcon}>
        <Ionicons name={icon} size={16} color={colors.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.detailLabel}>{label}</Text>
        {typeof value === "string" ? (
          <Text style={styles.detailValue}>{value}</Text>
        ) : (
          value
        )}
      </View>
    </View>
  );

  const summaryCard = (
    <View style={[styles.card, styles.padded]}>
      <View style={styles.summaryTop}>
        <View style={styles.summaryIcon}>
          <Ionicons name="alert-circle-outline" size={22} color={colors.accent} />
        </View>
        <View style={styles.summaryText}>
          <Text style={styles.summaryTitle}>{title}</Text>
          <View style={styles.tags}>
            <View style={styles.reference}>
              <Text style={styles.referenceText}>#{reference}</Text>
            </View>
            {agency ? (
              <View style={[styles.pill, { backgroundColor: agencyColor(agency) }]}>
                <Text style={styles.pillText}>{agency}</Text>
              </View>
            ) : null}
            {incidentLevel ? (
              <IncidentLevelBadge level={incidentLevel} isDark={isDark} />
            ) : null}
            {incident.injuryLevel ? (
              <View style={[styles.tag, { backgroundColor: injuryBadge.bg }]}>
                <Text style={[styles.tagText, { color: injuryBadge.text }]}>
                  Injury: {injuryBadge.label}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.summaryMeta}>
            {submitted ? `Submitted ${formatReportTime(submitted)} · ` : ""}
            Reported by {reporterName}
          </Text>
        </View>
        <View
          style={[styles.bigPill, { backgroundColor: reportStatusColor(currentStatus) }]}
        >
          <Text style={styles.bigPillText}>{currentStatusLabel}</Text>
        </View>
      </View>
      {incident.description ? (
        <Text style={styles.description}>{incident.description}</Text>
      ) : null}
    </View>
  );

  const videoCard = (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>INCIDENT VIDEO</Text>
      </View>
      {playableVideoUrl ? (
        <IncidentVideoPlayer
          uri={playableVideoUrl}
          style={styles.video}
          contentFit="contain"
        />
      ) : (
        <View style={[styles.video, styles.noVideo]}>
          <Ionicons name="videocam-off-outline" size={36} color={colors.muted} />
          <Text style={styles.noVideoText}>
            {incident.videoUrl
              ? "Video isn't available on this device"
              : "No video attached"}
          </Text>
        </View>
      )}
    </View>
  );

  const statusCard = (
    <View style={[styles.card, styles.padded]}>
      <Text style={styles.cardTitle}>UPDATE STATUS</Text>
      <Text style={styles.cardSub}>
        Tap a status to change it.
        {incident.userId ? " The reporter is told right away." : ""}
      </Text>
      <View style={styles.statusList}>
        {STATUS_OPTIONS.map((option) => {
          const isCurrent = currentStatus === option.key;
          return (
            <TouchableOpacity
              key={option.key}
              style={[
                styles.statusOption,
                isCurrent && {
                  borderColor: option.color,
                  backgroundColor: `${option.color}14`,
                },
                updatingStatus && !isCurrent && { opacity: 0.5 },
              ]}
              onPress={() => !isCurrent && handleStatusUpdate(option.key)}
              disabled={isCurrent || updatingStatus}
              accessibilityRole="button"
              accessibilityLabel={
                isCurrent
                  ? `${option.label}, the current status`
                  : `Change status to ${option.label}`
              }
            >
              <View style={[styles.statusIcon, { backgroundColor: `${option.color}1F` }]}>
                <Ionicons name={option.icon} size={18} color={option.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.statusLabel}>{option.label}</Text>
                <Text style={styles.statusHint}>{option.hint}</Text>
              </View>
              {isCurrent ? (
                <View style={[styles.currentChip, { backgroundColor: option.color }]}>
                  <Text style={styles.currentChipText}>Current</Text>
                </View>
              ) : (
                <Ionicons name="chevron-forward" size={16} color={colors.muted} />
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  const detailsCard = (
    <View style={[styles.card, styles.padded]}>
      <Text style={styles.cardTitle}>REPORT DETAILS</Text>
      <View style={styles.details}>
        {detail(
          "person-outline",
          "Reported by",
          <>
            <Text style={styles.detailValue}>{reporterName}</Text>
            {reporterProfile?.name && incident.userEmail ? (
              <Text style={styles.detailSub}>{incident.userEmail}</Text>
            ) : null}
            {reporterProfile?.phoneNumber ? (
              <Text
                style={[styles.detailSub, styles.phoneLink]}
                onPress={() =>
                  Linking.openURL(`tel:${reporterProfile.phoneNumber}`).catch(() => {})
                }
                accessibilityRole="link"
              >
                {reporterProfile.phoneNumber}
              </Text>
            ) : null}
          </>,
        )}
        {detail("alert-circle-outline", "Incident", incident.category || "Not specified")}
        {/* The same reference the reporter sees on their report. */}
        {detail("pricetag-outline", "Reference No.", `#${reference}`)}
        {detail(
          "calendar-outline",
          "Submitted",
          submitted ? formatReportTime(submitted) : "Unknown date",
        )}
        {incidentLevel
          ? detail(
              "flag-outline",
              "Incident Level",
              <IncidentLevelBadge
                level={incidentLevel}
                isDark={isDark}
                style={{ marginTop: 3 }}
              />,
            )
          : null}
        {incident.injuryLevel
          ? detail(
              "medkit-outline",
              "Injury Level",
              <View
                style={[
                  styles.tag,
                  { backgroundColor: injuryBadge.bg, alignSelf: "flex-start", marginTop: 3 },
                ]}
              >
                <Text style={[styles.tagText, { color: injuryBadge.text }]}>
                  {injuryBadge.label}
                </Text>
              </View>,
            )
          : null}
        {agency
          ? detail(
              "shield-outline",
              "Involved Agency",
              <>
                <Text style={styles.detailValue}>{agency}</Text>
                {agencyName(agency) !== agency ? (
                  <Text style={styles.detailSub}>{agencyName(agency)}</Text>
                ) : null}
              </>,
            )
          : null}
        {statusChangedAt
          ? detail(
              "time-outline",
              currentStatus === "resolved" ? "Resolved" : "Status changed",
              formatReportTime(statusChangedAt),
            )
          : null}
      </View>
    </View>
  );

  const locationCard = (
    <View style={[styles.card, styles.padded]}>
      <Text style={styles.cardTitle}>LOCATION</Text>
      <View style={styles.locationRow}>
        <Ionicons name="location-outline" size={18} color={reportStatusColor("resolved")} />
        <Text style={styles.locationText}>{locationText}</Text>
      </View>
      {coords ? (
        <>
          <LocationMap
            coords={coords}
            accuracy={incident.locationAccuracy}
            label={locationText}
            height={twoColumns ? 240 : 200}
            isDark={isDark}
            style={styles.map}
            actionLabel="View on map"
            onPress={() =>
              router.push({
                pathname: "/admin/map",
                params: { focus: incident.id },
              } as any)
            }
          />
          <Text style={styles.mapCaption}>
            {formatCoordinates(coords)}
            {incident.locationSource === "adjusted"
              ? " · pin placed by the reporter"
              : incident.locationAccuracy
                ? ` · accurate to about ${formatDistance(incident.locationAccuracy)}`
                : ""}
          </Text>
        </>
      ) : (
        <Text style={styles.noMap}>This report has no saved position to show on a map.</Text>
      )}
    </View>
  );

  const messageCard = (
    <View style={[styles.card, styles.padded]}>
      <Text style={styles.cardTitle}>MESSAGE TO REPORTER</Text>
      <Text style={styles.cardSub}>They get it in the Inbox of their app.</Text>
      <TextInput
        style={styles.messageInput}
        value={comment}
        onChangeText={setComment}
        placeholder="Write a message to the reporter..."
        placeholderTextColor={colors.muted}
        multiline
        accessibilityLabel="Message to the reporter"
      />
      <TouchableOpacity
        style={[styles.sendButton, (postingComment || !comment.trim()) && { opacity: 0.5 }]}
        onPress={handleComment}
        disabled={postingComment || !comment.trim()}
        accessibilityRole="button"
      >
        <Ionicons name="send" size={15} color={isDark ? "#0a0a0f" : "#fff"} />
        <Text style={styles.sendButtonText}>
          {postingComment ? "Sending..." : "Send Message"}
        </Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <View
      style={styles.page}
      onLayout={(event) => setPageWidth(event.nativeEvent.layout.width)}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pageHeader}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={goBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.pageTitle}>Incident Details</Text>
            <Text style={styles.pageSub} numberOfLines={1}>
              Incident Reports › #{reference}
            </Text>
          </View>
        </View>

        {summaryCard}

        {twoColumns ? (
          <View style={styles.columns}>
            <View style={styles.mainColumn}>
              {videoCard}
              {detailsCard}
            </View>
            <View style={styles.sideColumn}>
              {statusCard}
              {locationCard}
              {messageCard}
            </View>
          </View>
        ) : (
          <View style={styles.stack}>
            {videoCard}
            {statusCard}
            {detailsCard}
            {locationCard}
            {messageCard}
          </View>
        )}
      </ScrollView>

      {statusTarget ? (
        <StatusChangeDialog
          key={statusTarget.key}
          target={statusTarget}
          currentLabel={currentStatusLabel}
          hasReporter={Boolean(incident.userId)}
          isDark={isDark}
          onSave={saveStatus}
          onClose={closeStatusDialog}
        />
      ) : null}
    </View>
  );
}
