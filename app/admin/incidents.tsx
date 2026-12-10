import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { createVideoPlayer, type VideoThumbnail as VideoThumbnailImage } from "expo-video";
import * as React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { IncidentLevelBadge } from "../../components/IncidentLevelBadge";
import { adminColors } from "../../constants/adminColors";
import { AGENCIES, AGENCY_COLORS, type Agency } from "../../constants/agencies";
import { INCIDENT_CATEGORIES } from "../../constants/incidentCategories";
import { incidentLevelOf } from "../../constants/incidentLevels";
import { injuryLabel } from "../../constants/injuryLevels";
import { useAuth } from "../../contexts/AuthContext";
import { getIncidentsByAgency } from "../../services/firestoreService";
import { getIncidentVideoUrlCandidates } from "../../utils/incidentVideo";
import {
  onIncidentStatusChange,
  withIncidentStatus,
} from "../../utils/incidentStatusEvents";
import {
  formatReportTime,
  reportReference,
  reportStatusColor,
} from "../../utils/reportDisplay";
import { isStoredVideoUrl } from "../../utils/videoStore";
import { useColorScheme } from "../../utils/useColorScheme";

const INBOX_AGENCIES = AGENCIES;
type InboxAgency = Agency;

type Incident = {
  id: string;
  userEmail?: string;
  situation?: string;
  description?: string;
  injuryLevel?: string;
  incidentLevel?: string | null;
  category?: string;
  location?: string;
  status?: string;
  videoUrl?: string;
  involvedAgency?: string;
  createdAt?: { toDate: () => Date };
};

const ALL_CATEGORIES = "all";

const STATUS_FILTERS = ["all", "pending", "in_progress", "resolved"] as const;

// Whether a report matches every word searched for, in its type, place,
// details, reporter's email, agency, status or reference ("RPT-TPQ9RA").
function matchesSearch(incident: Incident, search: string) {
  const words = search.toLowerCase().replace(/#/g, "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [
    incident.category,
    incident.situation,
    incident.description,
    incident.location,
    incident.userEmail,
    incident.involvedAgency,
    (incident.status ?? "pending").replace("_", " "),
    reportReference(incident.id),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

// Space between the report cards.
const GRID_GAP = 16;

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  in_progress: "In Progress",
  resolved: "Resolved",
};

const thumbnailLoadingStyle = {
  alignItems: "center" as const,
  justifyContent: "center" as const,
  backgroundColor: "#000",
};

// A report saved before video upload was restored (or one saved from a
// device that never reached the backend) can have a file:// path that only
// ever existed on the reporting phone. That's not a "this admin can't play
// it" situation - createVideoPlayer() can throw synchronously trying to open a
// path that doesn't exist here at all, which without a guard would crash
// this list item's render and could blank the whole screen.
function isRemoteVideoUrl(uri: string): boolean {
  return uri.startsWith("http://") || uri.startsWith("https://");
}

function VideoThumbnail({
  uri,
  style,
  overlayStyle,
  onPress,
}: {
  uri: string;
  style: object;
  overlayStyle: object;
  onPress: () => void;
}) {
  // Videos stored in Firestore are only downloaded when opened: fetching every
  // one just to draw list thumbnails would eat the free plan's daily reads.
  if (isStoredVideoUrl(uri)) {
    return (
      <TouchableOpacity
        style={[style, thumbnailLoadingStyle]}
        onPress={onPress}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Open incident video"
      >
        <View style={overlayStyle}>
          <Ionicons name="play-circle" size={36} color="#fff" />
        </View>
      </TouchableOpacity>
    );
  }

  if (!isRemoteVideoUrl(uri)) {
    return (
      <View style={[style, thumbnailLoadingStyle]}>
        <Ionicons name="alert-circle-outline" size={28} color="#fff" />
      </View>
    );
  }

  // expo-video can't generate thumbnails on web ("not supported on Web yet"),
  // so the browser draws the first frame itself.
  if (Platform.OS === "web") {
    return <WebVideoThumbnail uri={uri} style={style} overlayStyle={overlayStyle} onPress={onPress} />;
  }

  return <RemoteVideoThumbnail uri={uri} style={style} overlayStyle={overlayStyle} onPress={onPress} />;
}

function WebVideoThumbnail({
  uri,
  style,
  overlayStyle,
  onPress,
}: {
  uri: string;
  style: object;
  overlayStyle: object;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={[style, thumbnailLoadingStyle]} onPress={onPress} activeOpacity={0.8}>
      {/* preload="metadata" + "#t=0.1" loads just enough to show a frame
          instead of downloading the whole video for every row. */}
      <video
        src={`${uri}#t=0.1`}
        preload="metadata"
        muted
        playsInline
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          pointerEvents: "none",
        }}
      />
      <View style={overlayStyle}>
        <Ionicons name="play-circle" size={36} color="#fff" />
      </View>
    </TouchableOpacity>
  );
}

function RemoteVideoThumbnail({
  uri,
  style,
  overlayStyle,
  onPress,
}: {
  uri: string;
  style: object;
  overlayStyle: object;
  onPress: () => void;
}) {
  const candidates = getIncidentVideoUrlCandidates(uri);
  const [failedSource, setFailedSource] = useState<{
    uri: string;
    index: number;
  } | null>(null);
  const [thumbnailResult, setThumbnailResult] = useState<{
    uri: string;
    thumbnail: VideoThumbnailImage;
  } | null>(null);
  const attemptIndex = failedSource?.uri === uri ? failedSource.index : 0;
  const source = candidates[attemptIndex];

  useEffect(() => {
    let cancelled = false;

    // The player is created and released here rather than via useVideoPlayer:
    // that hook memoizes the player but releases it in effect cleanup, so when
    // the effect re-runs (Fast Refresh, FlatList remounting rows) it hands back
    // an already-released native object and generateThumbnailsAsync fails with
    // "Cannot use shared object that was already released". Owning the
    // lifecycle also frees each row's native decoder once its frame is taken,
    // instead of holding one ExoPlayer open per list item.
    let player: ReturnType<typeof createVideoPlayer> | null = null;
    const releasePlayer = () => {
      try {
        player?.release();
      } catch {
        // Already released - nothing to do.
      }
      player = null;
    };

    // On web, generateThumbnailsAsync can throw synchronously (e.g. a CORS
    // "tainted canvas" error on cross-origin video URLs) instead of rejecting
    // a promise, which would otherwise bypass the .catch() below entirely.
    try {
      if (!source) return;
      player = createVideoPlayer(source);
      Promise.resolve(player.generateThumbnailsAsync(0, { maxWidth: 320 }))
        .then(([frame]) => {
          if (!cancelled && frame) {
            setThumbnailResult({ uri, thumbnail: frame });
          }
        })
        .catch((error) => {
          if (!cancelled) {
            console.warn("Error generating video thumbnail:", error);
            setFailedSource({ uri, index: attemptIndex + 1 });
          }
        })
        .finally(releasePlayer);
    } catch (error) {
      if (!cancelled) {
        console.warn("Error generating video thumbnail:", error);
        setFailedSource({ uri, index: attemptIndex + 1 });
      }
      releasePlayer();
    }

    return () => {
      cancelled = true;
      releasePlayer();
    };
  }, [attemptIndex, source, uri]);

  return (
    <TouchableOpacity style={style} onPress={onPress} activeOpacity={0.8}>
      {thumbnailResult?.uri === uri ? (
        <Image
          source={thumbnailResult.thumbnail}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, thumbnailLoadingStyle]}>
          {source ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="videocam-off-outline" size={28} color="#fff" />
          )}
        </View>
      )}
      <View style={overlayStyle}>
        <Ionicons name="play-circle" size={36} color="#fff" />
      </View>
    </TouchableOpacity>
  );
}

export default function AdminIncidentsScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const router = useRouter();
  const params = useLocalSearchParams<{ status?: string; q?: string }>();
  const { user, userRole } = useAuth();

  // Only super admins see every agency's inbox. An agency admin sees strictly
  // their own. An admin with no agency assigned sees nothing rather than
  // everything - failing open here is what let one agency read another's
  // reports whenever the user doc was missing its `agency` field.
  const restrictedAgency = userRole?.agency;
  const isSuperAdmin = userRole?.role === "super_admin";
  const visibleAgencies = useMemo<readonly InboxAgency[]>(() => {
    if (isSuperAdmin) return INBOX_AGENCIES;
    return restrictedAgency ? [restrictedAgency] : [];
  }, [isSuperAdmin, restrictedAgency]);

  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The side menu's Pending / In Progress / Resolved links open this list
  // with ?status= (each tap opens a fresh copy of the list, so reading it
  // once is enough). An unknown value shows everything rather than nothing.
  const [statusFilter, setStatusFilter] = useState<string>(() =>
    (STATUS_FILTERS as readonly string[]).includes(params.status ?? "")
      ? (params.status as string)
      : "all",
  );
  // What was typed in the header's search box (?q=), read once the same way.
  const [searchText, setSearchText] = useState(() => (params.q ?? "").trim());

  const loadIncidents = useCallback(
    async (isRefresh = false) => {
      // Firestore rules require request.auth to be populated; querying before
      // Firebase Auth has restored the session returns a permission error even
      // for a valid admin, so wait until the session is confirmed.
      if (!user) return;

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const results = await Promise.all(
        visibleAgencies.map((agency) => getIncidentsByAgency(agency)),
      );

      results.forEach((result, i) => {
        const agency = visibleAgencies[i];
        if (result.success) {
          console.log(
            `[admin/incidents] ${agency}: ${result.data?.length ?? 0} doc(s)`,
          );
        } else {
          console.warn(`[admin/incidents] ${agency} query failed:`, result.error);
        }
      });

      const failed = results.filter((result) => !result.success);
      setLoadError(
        failed.length > 0
          ? `Couldn't load ${failed.length} of ${results.length} agency inbox(es). Pull to refresh to retry.`
          : null,
      );

      const merged = results
        .filter((result) => result.success && result.data)
        .flatMap((result) => result.data as Incident[])
        .sort((a, b) => {
          const aTime = a.createdAt?.toDate?.().getTime() ?? 0;
          const bTime = b.createdAt?.toDate?.().getTime() ?? 0;
          return bTime - aTime;
        });
      setIncidents(merged);

      setLoading(false);
      setRefreshing(false);
    },
    [visibleAgencies, user],
  );

  useEffect(() => {
    loadIncidents();
  }, [loadIncidents]);

  // This list stays open under the detail page, so show a status changed
  // there (e.g. Resolved) as soon as the admin comes back.
  useEffect(
    () =>
      onIncidentStatusChange((incidentId, status) => {
        setIncidents((prev) => withIncidentStatus(prev, incidentId, status));
      }),
    [],
  );

  const [categoryFilter, setCategoryFilter] = useState<string>(ALL_CATEGORIES);

  // An agency admin gets their agency's full category list, so every type is
  // filterable even before the first report of it arrives. A super admin spans
  // all agencies, so they only get the categories actually present in reports.
  const categoryOptions = useMemo<readonly string[]>(() => {
    if (!isSuperAdmin && restrictedAgency) {
      return INCIDENT_CATEGORIES[restrictedAgency];
    }
    return [
      ...new Set(
        incidents.map((i) => i.category).filter((c): c is string => !!c),
      ),
    ].sort();
  }, [incidents, isSuperAdmin, restrictedAgency]);

  // A super admin's options are derived from the loaded reports, so deleting
  // the last report of the selected category removes its pill (or the whole
  // row) - fall back to "All" instead of leaving an invisible, unresettable
  // filter that hides every report.
  const activeCategoryFilter =
    categoryFilter === ALL_CATEGORIES || categoryOptions.includes(categoryFilter)
      ? categoryFilter
      : ALL_CATEGORIES;

  // The type and search filters; the status buttons count within these.
  const matchingIncidents = useMemo(
    () =>
      incidents.filter(
        (i) =>
          (activeCategoryFilter === ALL_CATEGORIES ||
            i.category === activeCategoryFilter) &&
          matchesSearch(i, searchText),
      ),
    [incidents, activeCategoryFilter, searchText],
  );
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: matchingIncidents.length,
      pending: 0,
      in_progress: 0,
      resolved: 0,
    };
    matchingIncidents.forEach((i) => {
      const status = i.status ?? "pending";
      if (status in counts) counts[status] += 1;
    });
    return counts;
  }, [matchingIncidents]);
  const filteredIncidents = useMemo(
    () =>
      matchingIncidents.filter(
        (i) => statusFilter === "all" || (i.status ?? "pending") === statusFilter,
      ),
    [matchingIncidents, statusFilter],
  );

  // Cards per row, from the width the page actually has. Measured, not read
  // from the window: the web page is built ahead of time without a screen
  // size and the first draw has to match it, so it starts as a phone.
  const [pageWidth, setPageWidth] = useState(0);
  const width = pageWidth || 360;
  const pad = width >= 700 ? 24 : 16;
  const inner = width - pad * 2;
  const columns = inner >= 1080 ? 3 : inner >= 640 ? 2 : 1;
  const cardWidth = (inner - GRID_GAP * (columns - 1)) / columns;
  const colors = adminColors(isDark);


  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.page,
    },
    top: {
      paddingHorizontal: pad,
      paddingTop: 20,
      paddingBottom: 14,
      gap: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.page,
    },
    titleRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      alignItems: "center",
      rowGap: 12,
      columnGap: 16,
    },
    titleBox: {
      flexShrink: 1,
    },
    title: {
      fontSize: width >= 700 ? 22 : 20,
      fontWeight: "700",
      color: colors.text,
    },
    subtitle: {
      fontSize: 13,
      color: colors.body,
      marginTop: 2,
    },
    search: {
      width: width >= 700 ? 320 : "100%",
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      backgroundColor: colors.card,
    },
    searchInput: {
      flex: 1,
      paddingVertical: 9,
      fontSize: 13,
      color: colors.text,
      ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
    },
    errorBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: isDark ? "#3a1a1a" : "#fdecea",
      borderRadius: 8,
      padding: 8,
    },
    errorBannerText: {
      flex: 1,
      fontSize: 12,
      color: "#FF3B30",
    },
    // Status buttons, with how many reports each has.
    statusRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    statusChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    statusChipActive: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    statusChipText: {
      fontSize: 12,
      fontWeight: "600",
      color: colors.text,
    },
    statusChipTextActive: {
      color: isDark ? "#0a0a0f" : "#ffffff",
    },
    statusCount: {
      fontSize: 12,
      fontWeight: "700",
      color: colors.muted,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    // Incident type buttons - scroll sideways, agencies have 6-7 types.
    categoryRow: {
      gap: 6,
    },
    categoryPill: {
      paddingVertical: 5,
      paddingHorizontal: 11,
      borderRadius: 999,
      backgroundColor: colors.soft,
      borderWidth: 1,
      borderColor: colors.border,
    },
    categoryPillActive: {
      backgroundColor: colors.accentTint,
      borderColor: colors.accent,
    },
    categoryPillText: {
      fontSize: 12,
      color: colors.body,
    },
    categoryPillTextActive: {
      color: colors.accent,
      fontWeight: "700",
    },
    // Grid
    listContent: {
      paddingHorizontal: pad,
      paddingTop: 18,
      paddingBottom: 40,
    },
    gridRow: {
      gap: GRID_GAP,
    },
    emptyContainer: {
      alignItems: "center",
      paddingTop: 60,
      paddingHorizontal: 24,
    },
    emptyText: {
      fontSize: 15,
      color: colors.muted,
      marginTop: 12,
      textAlign: "center",
    },
    card: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 12,
      overflow: "hidden",
      marginBottom: GRID_GAP,
      boxShadow: isDark ? undefined : "0px 1px 2px rgba(15, 23, 42, 0.05)",
    },
    thumbnail: {
      width: "100%",
      aspectRatio: 16 / 9,
      backgroundColor: "#0f172a",
      overflow: "hidden",
    },
    thumbnailPlayOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.15)",
    },
    noVideo: {
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: colors.soft,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    noVideoText: {
      fontSize: 12,
      color: colors.muted,
    },
    cardBody: {
      flex: 1,
      padding: 14,
      gap: 10,
    },
    cardTop: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
    },
    cardTitle: {
      flex: 1,
      fontSize: 16,
      fontWeight: "700",
      color: colors.text,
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
    tagsRow: {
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
      fontSize: 11,
      fontWeight: "600",
      color: colors.muted,
    },
    meta: {
      gap: 5,
    },
    metaRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
    },
    metaIcon: {
      marginTop: 1,
    },
    metaText: {
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
      color: colors.body,
    },
    viewDetailButton: {
      marginTop: "auto",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: colors.accentTint,
      paddingVertical: 10,
      borderRadius: 8,
    },
    viewDetailText: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: "700",
    },
  });

  const metaRow = (icon: keyof typeof Ionicons.glyphMap, text: string) => (
    <View style={styles.metaRow}>
      <Ionicons name={icon} size={15} color={colors.muted} style={styles.metaIcon} />
      <Text style={styles.metaText} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );

  const renderIncident = ({ item }: { item: Incident }) => {
    const level = incidentLevelOf(item);
    const title =
      item.category || item.situation || item.description || "Incident Report";
    const submitted = item.createdAt?.toDate?.();
    const open = () =>
      router.push({ pathname: "/admin/incident-detail", params: { id: item.id } });
    return (
      <View style={[styles.card, { width: cardWidth }]}>
        {item.videoUrl ? (
          <VideoThumbnail
            uri={item.videoUrl}
            style={styles.thumbnail}
            overlayStyle={styles.thumbnailPlayOverlay}
            onPress={open}
          />
        ) : (
          <View style={[styles.thumbnail, styles.noVideo]}>
            <Ionicons name="videocam-off-outline" size={24} color={colors.muted} />
            <Text style={styles.noVideoText}>No video</Text>
          </View>
        )}
        <View style={styles.cardBody}>
          <View style={styles.cardTop}>
            <Text style={styles.cardTitle} numberOfLines={2}>
              {title}
            </Text>
            <View
              style={[styles.pill, { backgroundColor: reportStatusColor(item.status) }]}
            >
              <Text style={styles.pillText}>
                {STATUS_LABELS[item.status ?? "pending"] ?? "Pending"}
              </Text>
            </View>
          </View>
          <View style={styles.tagsRow}>
            <View style={styles.reference}>
              <Text style={styles.referenceText}>#{reportReference(item.id)}</Text>
            </View>
            {item.involvedAgency ? (
              <View
                style={[
                  styles.pill,
                  {
                    backgroundColor:
                      AGENCY_COLORS[item.involvedAgency as keyof typeof AGENCY_COLORS] ||
                      "#999",
                  },
                ]}
              >
                <Text style={styles.pillText}>{item.involvedAgency}</Text>
              </View>
            ) : null}
            {level ? <IncidentLevelBadge level={level} isDark={isDark} /> : null}
          </View>
          <View style={styles.meta}>
            {metaRow("person-outline", item.userEmail || "Unknown reporter")}
            {metaRow("location-outline", item.location || "Location not provided")}
            {metaRow(
              "time-outline",
              submitted ? formatReportTime(submitted) : "Unknown date",
            )}
            {item.injuryLevel
              ? metaRow("medkit-outline", `Injury: ${injuryLabel(item.injuryLevel)}`)
              : null}
          </View>
          <TouchableOpacity
            style={styles.viewDetailButton}
            onPress={open}
            accessibilityRole="button"
            accessibilityLabel={`View details of ${title}`}
          >
            <Ionicons name="eye-outline" size={16} color={colors.accent} />
            <Text style={styles.viewDetailText}>View Details</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const scope = isSuperAdmin
    ? " · all agencies"
    : restrictedAgency
      ? ` · ${restrictedAgency}`
      : "";

  return (
    <View
      style={styles.container}
      onLayout={(event) => setPageWidth(event.nativeEvent.layout.width)}
    >
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <View style={styles.titleBox}>
            <Text style={styles.title}>Incident Reports</Text>
            <Text style={styles.subtitle}>
              {loading
                ? "Loading reports..."
                : filteredIncidents.length === incidents.length
                  ? `${incidents.length} ${incidents.length === 1 ? "report" : "reports"}${scope}`
                  : `${filteredIncidents.length} of ${incidents.length} reports${scope}`}
            </Text>
          </View>
          {/* Filters as you type; the header's search box opens it filled in. */}
          <View style={styles.search}>
            {loading ? null : (
              <Ionicons name="search-outline" size={16} color={colors.muted} />
            )}
            <TextInput
              style={styles.searchInput}
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search type, place, reporter, ID..."
              placeholderTextColor={colors.muted}
              returnKeyType="search"
              accessibilityLabel="Search these reports"
            />
            {searchText ? (
              <TouchableOpacity
                onPress={() => setSearchText("")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {loadError && (
          <View style={styles.errorBanner}>
            <Ionicons name="warning-outline" size={16} color="#FF3B30" />
            <Text style={styles.errorBannerText}>{loadError}</Text>
          </View>
        )}

        <View style={styles.statusRow}>
          {STATUS_FILTERS.map((filter) => {
            const active = statusFilter === filter;
            return (
              <TouchableOpacity
                key={filter}
                style={[styles.statusChip, active && styles.statusChipActive]}
                onPress={() => setStatusFilter(filter)}
                accessibilityRole="button"
                accessibilityLabel={`${filter === "all" ? "All" : STATUS_LABELS[filter]}: ${statusCounts[filter]}`}
              >
                {filter === "all" ? null : (
                  <View
                    style={[styles.statusDot, { backgroundColor: reportStatusColor(filter) }]}
                  />
                )}
                <Text style={[styles.statusChipText, active && styles.statusChipTextActive]}>
                  {filter === "all" ? "All" : STATUS_LABELS[filter]}
                </Text>
                {loading ? null : (
                  <Text
                    style={[styles.statusCount, active && styles.statusChipTextActive]}
                  >
                    {statusCounts[filter]}
                  </Text>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {categoryOptions.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRow}
          >
            {[ALL_CATEGORIES, ...categoryOptions].map((category) => {
              const active = activeCategoryFilter === category;
              return (
                <TouchableOpacity
                  key={category}
                  style={[styles.categoryPill, active && styles.categoryPillActive]}
                  onPress={() => setCategoryFilter(category)}
                >
                  <Text
                    style={[styles.categoryPillText, active && styles.categoryPillTextActive]}
                  >
                    {category === ALL_CATEGORIES ? "All types" : category}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>

      {loading ? (
        <View style={styles.emptyContainer}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : (
        <FlatList
          // A new list when the number of cards per row changes.
          key={`grid-${columns}`}
          data={filteredIncidents}
          keyExtractor={(item) => item.id}
          renderItem={renderIncident}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadIncidents(true)}
              tintColor={colors.accent}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons
                name={
                  visibleAgencies.length === 0
                    ? "alert-circle-outline"
                    : "document-text-outline"
                }
                size={48}
                color={isDark ? "#555" : "#ccc"}
              />
              <Text style={styles.emptyText}>
                {visibleAgencies.length === 0
                  ? "This admin account has no agency assigned, so it has no inbox to show."
                  : incidents.length > 0
                    ? "No reports match these filters"
                    : "No reports yet"}
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}
