import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type MapLine,
  type MapMarker,
  type MapStartView,
  TileMap,
} from "../../components/TileMap";
import { IncidentLevelBadge } from "../../components/IncidentLevelBadge";
import { AGENCIES, AGENCY_COLORS, type Agency } from "../../constants/agencies";
import { incidentLevelOf } from "../../constants/incidentLevels";
import { injuryLabel } from "../../constants/injuryLevels";
import {
  INCIDENT_STATUSES,
  type IncidentStatusKey,
} from "../../constants/incidentStatus";
import { useAuth } from "../../contexts/AuthContext";
import {
  getReporterProfile,
  type ReporterProfile,
  subscribeToAgencyIncidents,
} from "../../services/firestoreService";
import { showAlert } from "../../utils/crossPlatformAlert";
import {
  type DrivingRoute,
  fetchDrivingRoute,
  formatDriveTime,
  getDevicePosition,
  openGoogleMapsDirections,
  openWazeDirections,
  straightLineDistance,
} from "../../utils/directions";
import {
  type Coordinates,
  formatCoordinates,
  formatDistance,
  isCoordinatesText,
  lookupAddress,
  reportCoordinates,
} from "../../utils/location";
import { useColorScheme } from "../../utils/useColorScheme";

type MapIncident = {
  id: string;
  category?: string;
  situation?: string;
  description?: string;
  location?: string;
  status?: string;
  involvedAgency?: string;
  incidentLevel?: string | null;
  injuryLevel?: string;
  coordinates?: Coordinates | null;
  latitude?: number;
  longitude?: number;
  locationAccuracy?: number | null;
  /** "adjusted" when the reporter moved the pin by hand. */
  locationSource?: string | null;
  userId?: string;
  userEmail?: string;
  createdAt?: { toDate: () => Date };
};

type Located = { incident: MapIncident; coords: Coordinates };
type Filter = "all" | IncidentStatusKey;

/** Getting from the admin's position to one report, step by step. */
type Directions =
  | { incidentId: string; stage: "locating" }
  | { incidentId: string; stage: "routing"; from: Coordinates; accuracy: number | null }
  | {
      incidentId: string;
      stage: "ready";
      from: Coordinates;
      accuracy: number | null;
      /** null: no road route - see routeFailed for why. */
      route: DrivingRoute | null;
      /** The route couldn't be asked for (offline, say), not "there is none". */
      routeFailed: boolean;
    }
  | { incidentId: string; stage: "no-location"; reason: "denied" | "unavailable" };

const ROUTE_COLOR = "#007AFF";
// Beyond this, the admin is told their start point is only approximate
// (e.g. a desktop browser placing itself by its internet connection).
const ROUGH_START_M = 500;

const FILTERS: { key: Filter; label: string; color?: string }[] = [
  { key: "all", label: "All" },
  ...INCIDENT_STATUSES.map((s) => ({ key: s.key, label: s.label, color: s.color })),
];

// A report opened from its own page is shown this close.
const FOCUS_ZOOM = 17;
// Room the details card takes at the bottom of the map, so a tapped pin
// can slide up out from under it.
const CARD_SPACE = 340;

/** "Monday, November 24, 2026". */
function formatDay(date: Date) {
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** "3:15 PM". */
function formatTime(date: Date) {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "just now", "5 min ago", "3 hours ago", "2 days ago". */
function timeAgo(date: Date, now: number) {
  const minutes = Math.floor((now - date.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function statusOf(incident: MapIncident) {
  return (
    INCIDENT_STATUSES.find((s) => s.key === incident.status) ??
    INCIDENT_STATUSES[0]
  );
}

function titleOf(incident: MapIncident) {
  return incident.category || incident.situation || "Incident Report";
}

export default function IncidentMapScreen() {
  const isDark = useColorScheme() === "dark";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const { user, userRole } = useAuth();

  // Same scoping as the Incident Reports list: super admins see every agency,
  // an agency admin only their own, and an admin with no agency nothing.
  const isSuperAdmin = userRole?.role === "super_admin";
  const restrictedAgency = userRole?.agency;
  const visibleAgencies = useMemo<readonly Agency[]>(
    () => (isSuperAdmin ? AGENCIES : restrictedAgency ? [restrictedAgency] : []),
    [isSuperAdmin, restrictedAgency],
  );

  const [incidents, setIncidents] = useState<MapIncident[] | null>(null);
  const [startView, setStartView] = useState<MapStartView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [selection, setSelection] = useState<{ ids: string[]; index: number } | null>(null);
  // Reports that came in while the map was open: ringed until looked at.
  const [newIds, setNewIds] = useState<string[]>([]);
  // Every report already on the map, to tell which ones are new.
  const knownIds = useRef<Set<string> | null>(null);

  // Firestore refuses the reads until the restored sign-in (and with it the
  // admin's role and agency) has loaded.
  const ready = Boolean(user && userRole);

  // Live: Firestore sends the whole list again whenever a report for these
  // agencies is added, changes status or is deleted, so the map is never
  // out of date and needs no refresh button.
  useEffect(() => {
    if (!ready) return;
    knownIds.current = null;
    return subscribeToAgencyIncidents(visibleAgencies, (docs, failed) => {
      const list = docs as MapIncident[];
      const ids = list.map((incident) => incident.id);
      const previous = knownIds.current;
      knownIds.current = new Set(ids);
      if (previous) {
        const added = ids.filter((id) => !previous.has(id));
        if (added.length > 0) setNewIds((current) => [...current, ...added]);
      }

      setIncidents(list);
      setLoadError(
        failed > 0
          ? `Couldn't load ${failed} of ${visibleAgencies.length} agency inbox(es). Reopen this page to try again.`
          : null,
      );

      // The first answer decides where the map starts. Opened from a
      // report's page: start on that report, already chosen.
      if (!previous) {
        const target = focus ? list.find((i) => i.id === focus) : undefined;
        const targetCoords = target ? reportCoordinates(target) : null;
        setStartView(
          (current) =>
            current ??
            (targetCoords
              ? { center: targetCoords, zoom: FOCUS_ZOOM }
              : {
                  fit: list
                    .map(reportCoordinates)
                    .filter((c): c is Coordinates => c !== null),
                }),
        );
        if (target && targetCoords) {
          setSelection((current) => current ?? { ids: [target.id], index: 0 });
        }
      }
    });
  }, [ready, visibleAgencies, focus]);

  const located: Located[] = (incidents ?? []).flatMap((incident) => {
    const coords = reportCoordinates(incident);
    return coords ? [{ incident, coords }] : [];
  });
  const withoutLocation = (incidents?.length ?? 0) - located.length;
  const countFor = (key: Filter) =>
    key === "all"
      ? located.length
      : located.filter(({ incident }) => statusOf(incident).key === key).length;
  const shown = located.filter(
    ({ incident }) => filter === "all" || statusOf(incident).key === filter,
  );
  const markers: MapMarker[] = shown.map(({ incident, coords }) => {
    const status = statusOf(incident);
    const isNew = newIds.includes(incident.id);
    return {
      id: incident.id,
      coords,
      color: status.color,
      rank: INCIDENT_STATUSES.indexOf(status),
      label: `${titleOf(incident)}, ${status.label}${isNew ? ", new" : ""}`,
      highlighted: isNew,
    };
  });

  // The chosen report(s) - a filter can hide them.
  const selectedIds = (selection?.ids ?? []).filter((id) =>
    shown.some(({ incident }) => incident.id === id),
  );
  const selectedIndex = Math.min(selection?.index ?? 0, Math.max(selectedIds.length - 1, 0));
  const current = shown.find(({ incident }) => incident.id === selectedIds[selectedIndex]);

  // Older web reports saved only "lat, lng" - look the address up for the card.
  const needsAddress = Boolean(current && isCoordinatesText(current.incident.location));
  const latitude = current?.coords.latitude;
  const longitude = current?.coords.longitude;
  const [foundAddress, setFoundAddress] = useState<{ key: string; address: string | null } | null>(null);
  useEffect(() => {
    if (!needsAddress || latitude == null || longitude == null) return;
    let cancelled = false;
    lookupAddress({ latitude, longitude }).then((address) => {
      if (!cancelled) setFoundAddress({ key: `${latitude},${longitude}`, address });
    });
    return () => {
      cancelled = true;
    };
  }, [needsAddress, latitude, longitude]);
  const lookedUp =
    foundAddress?.key === `${latitude},${longitude}` ? foundAddress.address : null;
  const address = current
    ? (needsAddress ? lookedUp : current.incident.location) ||
      current.incident.location ||
      formatCoordinates(current.coords)
    : "";

  // Who sent the chosen report: name and contact details come from their
  // profile, looked up when the card opens.
  const reporterId = current?.incident.userId;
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
  // undefined while it is still being looked up.
  const reporterProfile =
    reporter && reporter.uid === reporterId ? reporter.profile : undefined;
  const reporterEmail = current?.incident.userEmail || reporterProfile?.email || null;
  const reporterName =
    reporterProfile?.name ??
    (reporterProfile === undefined && reporterId ? "Loading..." : null);
  const reporterPhone = reporterProfile?.phoneNumber ?? null;

  const level = current ? incidentLevelOf(current.incident) : null;
  const created = current?.incident.createdAt?.toDate?.();
  const locationNote =
    current?.incident.locationSource === "adjusted"
      ? " (pin placed by the reporter)"
      : current?.incident.locationAccuracy
        ? ` (±${formatDistance(current.incident.locationAccuracy)})`
        : "";

  // The clock for "5 min ago", ticking twice a minute. (Never read during
  // the first render, so the pre-built web page still matches.)
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  // Directions to the chosen report, drawn on this map.
  const [directions, setDirections] = useState<Directions | null>(null);
  // Bumped to drop an answer that arrives after the admin moved on.
  const directionsRequest = useRef(0);
  const stopDirections = () => {
    directionsRequest.current += 1;
    setDirections(null);
  };
  const startDirections = async ({ incident, coords }: Located) => {
    const request = ++directionsRequest.current;
    const isLatest = () => directionsRequest.current === request;
    const incidentId = incident.id;
    setDirections({ incidentId, stage: "locating" });
    const position = await getDevicePosition();
    if (!isLatest()) return;
    if (!position.ok) {
      setDirections({ incidentId, stage: "no-location", reason: position.reason });
      return;
    }
    const from = position.coords;
    setDirections({ incidentId, stage: "routing", from, accuracy: position.accuracy });
    const result = await fetchDrivingRoute(from, coords);
    if (!isLatest()) return;
    setDirections({
      incidentId,
      stage: "ready",
      from,
      accuracy: position.accuracy,
      route: result.ok ? result.route : null,
      routeFailed: !result.ok && result.reason === "failed",
    });
  };

  const trip = current && directions?.incidentId === current.incident.id ? directions : null;
  const tripFrom = trip && "from" in trip ? trip.from : null;
  const tripRoute = trip?.stage === "ready" ? trip.route : null;
  const routeLines: MapLine[] = [];
  let routeFit: { key: string; points: Coordinates[] } | null = null;
  if (current && trip?.stage === "ready") {
    if (tripRoute) {
      const { path } = tripRoute;
      routeLines.push(
        // Dotted: from where you are to the nearest road, and from the end
        // of the road to the pin.
        { points: [trip.from, path[0]], color: ROUTE_COLOR, width: 4, dashed: true },
        { points: path, color: ROUTE_COLOR, width: 6 },
        { points: [path[path.length - 1], current.coords], color: ROUTE_COLOR, width: 4, dashed: true },
      );
    } else {
      routeLines.push({
        points: [trip.from, current.coords],
        color: ROUTE_COLOR,
        width: 4,
        dashed: true,
      });
    }
    routeFit = {
      key: `${current.incident.id}|${trip.from.latitude},${trip.from.longitude}|${tripRoute ? "road" : "line"}`,
      points: [trip.from, current.coords, ...(tripRoute?.path ?? [])],
    };
  }

  // What the directions box says, by stage.
  let tripMain = "";
  let tripSub = "";
  if (trip?.stage === "locating") {
    tripMain = "Finding your location...";
    tripSub = "Allow location access if you're asked.";
  } else if (trip?.stage === "routing") {
    tripMain = "Finding the fastest route...";
    tripSub = "From your location, by car.";
  } else if (trip?.stage === "ready" && current) {
    const rough =
      trip.accuracy !== null && trip.accuracy > ROUGH_START_M
        ? ` Your location is approximate (±${formatDistance(trip.accuracy)}).`
        : "";
    if (tripRoute) {
      tripMain = `${formatDriveTime(tripRoute.duration)} · ${formatDistance(tripRoute.distance)}`;
      tripSub = `By car from your location, without traffic.${rough}`;
    } else {
      tripMain = `${formatDistance(straightLineDistance(trip.from, current.coords))} away`;
      tripSub = `In a straight line - ${
        trip.routeFailed
          ? "the road route couldn't be loaded right now"
          : "no road route was found"
      }. Google Maps or Waze can still guide you.${rough}`;
    }
  } else if (trip?.stage === "no-location") {
    tripMain =
      trip.reason === "denied" ? "Location access is off" : "Couldn't find your location";
    tripSub =
      trip.reason === "denied"
        ? `${
            Platform.OS === "web"
              ? "Allow location for this site"
              : "Allow location for this app in your phone's settings"
          } to see the route from you. Google Maps and Waze still work.`
        : "Google Maps and Waze can still guide you there.";
  }

  // How much of the map the details card covers, measured once it's drawn.
  const [cardHeight, setCardHeight] = useState<number | null>(null);
  const mapBottomInset =
    current && cardHeight ? cardHeight + 34 + insets.bottom : CARD_SPACE + insets.bottom;

  const notice =
    incidents === null
      ? null
      : visibleAgencies.length === 0
        ? "This admin account has no agency assigned, so it has no reports to show."
        : located.length === 0
          ? "No reports with a location yet."
          : shown.length === 0
            ? `No ${FILTERS.find((f) => f.key === filter)?.label.toLowerCase()} reports on the map.`
            : null;

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? "#0a0a0f" : "#f0f2f5",
    },
    header: {
      padding: 16,
      paddingBottom: 12,
      backgroundColor: isDark ? "#1a1a2e" : "#ffffff",
      boxShadow: "0px 1px 4px rgba(0, 0, 0, 0.1)",
      zIndex: 1,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
    },
    headerTitle: {
      flex: 1,
      fontSize: 20,
      fontWeight: "bold",
      color: isDark ? "#fff" : "#1a1a2e",
    },
    liveBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
      backgroundColor: isDark ? "#123a22" : "#e6f7ec",
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: "#34C759",
    },
    liveText: {
      fontSize: 12,
      fontWeight: "700",
      color: isDark ? "#7ee2a0" : "#1e8e3e",
    },
    subtitle: {
      fontSize: 13,
      color: isDark ? "#aaa" : "#666",
      marginTop: 2,
    },
    errorBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: isDark ? "#3a1a1a" : "#fdecea",
      borderRadius: 8,
      padding: 8,
      marginTop: 10,
    },
    errorBannerText: {
      flex: 1,
      fontSize: 12,
      color: "#FF3B30",
    },
    filterRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginTop: 10,
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 16,
      backgroundColor: isDark ? "#2a2a4e" : "#f0f0f5",
    },
    pillActive: {
      backgroundColor: "#007AFF",
    },
    pillText: {
      fontSize: 12,
      fontWeight: "600",
      color: isDark ? "#ccc" : "#666",
    },
    pillTextActive: {
      color: "#fff",
    },
    pillDot: {
      width: 9,
      height: 9,
      borderRadius: 5,
      borderWidth: 1,
      borderColor: "#fff",
    },
    mapArea: {
      flex: 1,
    },
    centered: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    notice: {
      position: "absolute",
      top: 12,
      left: 12,
      right: 66,
      alignItems: "flex-start",
    },
    noticeBox: {
      backgroundColor: isDark ? "rgba(26, 26, 46, 0.95)" : "rgba(255, 255, 255, 0.95)",
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      boxShadow: "0px 1px 4px rgba(0, 0, 0, 0.2)",
    },
    noticeText: {
      fontSize: 13,
      color: isDark ? "#ddd" : "#333",
    },
    card: {
      position: "absolute",
      left: 12,
      right: 12,
      bottom: 26 + insets.bottom,
      alignSelf: "center",
      maxWidth: 520,
      // Never taller than the map: on a small screen the details scroll.
      maxHeight: "90%",
      marginHorizontal: "auto",
      backgroundColor: isDark ? "#1a1a2e" : "#ffffff",
      borderRadius: 16,
      padding: 14,
      boxShadow: "0px 2px 10px rgba(0, 0, 0, 0.25)",
    },
    cardTop: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
    },
    cardTitle: {
      fontSize: 16,
      fontWeight: "700",
      color: isDark ? "#fff" : "#1a1a2e",
    },
    badges: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginTop: 6,
    },
    badge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
    },
    badgeText: {
      color: "#fff",
      fontSize: 10,
      fontWeight: "700",
      textTransform: "uppercase",
    },
    closeButton: {
      padding: 4,
    },
    details: {
      flexGrow: 0,
      flexShrink: 1,
      marginTop: 10,
    },
    detailsContent: {
      gap: 7,
    },
    detailRow: {
      flexDirection: "row",
      alignItems: "flex-start",
    },
    detailIcon: {
      width: 22,
      marginTop: 1,
    },
    detailLabel: {
      width: 86,
      fontSize: 12,
      lineHeight: 18,
      color: isDark ? "#888" : "#777",
    },
    detailValueBox: {
      flex: 1,
    },
    detailValue: {
      fontSize: 13,
      lineHeight: 18,
      fontWeight: "600",
      color: isDark ? "#fff" : "#1a1a2e",
    },
    detailSub: {
      fontSize: 12,
      lineHeight: 17,
      color: isDark ? "#aaa" : "#555",
    },
    phoneLink: {
      color: "#007AFF",
      fontWeight: "600",
    },
    pager: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
      marginTop: 10,
    },
    pagerText: {
      fontSize: 13,
      fontWeight: "600",
      color: isDark ? "#ccc" : "#444",
    },
    cardActions: {
      flexDirection: "row",
      gap: 8,
      marginTop: 12,
    },
    primaryButton: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: "#007AFF",
      paddingVertical: 10,
      borderRadius: 10,
    },
    primaryButtonText: {
      color: "#fff",
      fontSize: 14,
      fontWeight: "700",
    },
    secondaryButton: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: isDark ? "#2a2a4e" : "#e8f0fe",
      paddingVertical: 10,
      borderRadius: 10,
    },
    secondaryButtonText: {
      color: "#007AFF",
      fontSize: 14,
      fontWeight: "700",
    },
    routeBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginTop: 12,
      padding: 10,
      borderRadius: 10,
      backgroundColor: isDark ? "#16284a" : "#eef5ff",
      borderWidth: 1,
      borderColor: isDark ? "#24427a" : "#cfe3ff",
    },
    routeIcon: {
      width: 26,
      alignItems: "center",
    },
    routeText: {
      flex: 1,
    },
    routeMain: {
      fontSize: 16,
      fontWeight: "800",
      color: isDark ? "#fff" : "#1a1a2e",
    },
    routeSub: {
      fontSize: 12,
      lineHeight: 16,
      marginTop: 2,
      color: isDark ? "#aab4c8" : "#555",
    },
    routeClose: {
      padding: 4,
      alignSelf: "flex-start",
    },
  });

  const subtitle =
    incidents === null
      ? "Loading reports..."
      : `${located.length} report${located.length === 1 ? "" : "s"} on the map` +
        (withoutLocation > 0 ? ` · ${withoutLocation} without a location` : "");

  // One labelled line of the details card.
  const detailRow = (
    icon: keyof typeof Ionicons.glyphMap,
    label: string,
    value: string,
    extra?: ReactNode,
    maxLines?: number,
  ) => (
    <View style={styles.detailRow}>
      <Ionicons name={icon} size={15} color="#007AFF" style={styles.detailIcon} />
      <Text style={styles.detailLabel}>{label}</Text>
      <View style={styles.detailValueBox}>
        <Text style={styles.detailValue} numberOfLines={maxLines}>
          {value}
        </Text>
        {extra}
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={styles.headerTitle}>Incident Map</Text>
          {/* Only once reports have loaded. (No icon font here: an icon in
              the first render broke the web page's hand-over from its
              pre-built HTML, React error #418, if the font loaded mid-way.) */}
          {incidents !== null && !loadError ? (
            <View style={styles.liveBadge} accessibilityLabel="Updates live">
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>Live</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.subtitle}>{subtitle}</Text>

        {loadError && (
          <View style={styles.errorBanner}>
            <Ionicons name="warning-outline" size={16} color="#FF3B30" />
            <Text style={styles.errorBannerText}>{loadError}</Text>
          </View>
        )}

        {/* Four short pills: they wrap onto a second line on narrow phones. */}
        <View style={styles.filterRow}>
          {FILTERS.map(({ key, label, color }) => {
            const active = filter === key;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => setFilter(key)}
              >
                {color ? (
                  <View style={[styles.pillDot, { backgroundColor: color }]} />
                ) : null}
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {`${label} (${countFor(key)})`}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.mapArea}>
        {startView ? (
          <TileMap
            markers={markers}
            startView={startView}
            selectedIds={selectedIds}
            onSelect={(ids) => {
              setSelection(ids ? { ids, index: 0 } : null);
              stopDirections();
              // Looked at: no longer new.
              if (ids) setNewIds((current) => current.filter((id) => !ids.includes(id)));
            }}
            bottomInset={mapBottomInset}
            lines={routeLines}
            userLocation={tripFrom}
            fitTo={routeFit}
            isDark={isDark}
          />
        ) : (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color="#007AFF" />
          </View>
        )}

        {notice ? (
          <View style={styles.notice} pointerEvents="none">
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          </View>
        ) : null}

        {current ? (
          <View
            style={styles.card}
            onLayout={(event) => setCardHeight(Math.round(event.nativeEvent.layout.height))}
          >
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{titleOf(current.incident)}</Text>
                <View style={styles.badges}>
                  <View style={[styles.badge, { backgroundColor: statusOf(current.incident).color }]}>
                    <Text style={styles.badgeText}>{statusOf(current.incident).label}</Text>
                  </View>
                  {current.incident.involvedAgency ? (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor:
                            AGENCY_COLORS[current.incident.involvedAgency as Agency] ?? "#999",
                        },
                      ]}
                    >
                      <Text style={styles.badgeText}>{current.incident.involvedAgency}</Text>
                    </View>
                  ) : null}
                  {level ? <IncidentLevelBadge level={level} isDark={isDark} /> : null}
                </View>
              </View>
              <TouchableOpacity
                style={styles.closeButton}
                onPress={() => {
                  setSelection(null);
                  stopDirections();
                }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={22} color={isDark ? "#aaa" : "#666"} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.details}
              contentContainerStyle={styles.detailsContent}
            >
              {detailRow(
                "person-outline",
                "Reported by",
                reporterName ?? reporterEmail ?? "Unknown",
                (reporterName && reporterEmail) || reporterPhone ? (
                  <Text style={styles.detailSub}>
                    {reporterName ? reporterEmail : null}
                    {reporterPhone ? (
                      <Text
                        style={styles.phoneLink}
                        onPress={() =>
                          Linking.openURL(`tel:${reporterPhone}`).catch(() => {})
                        }
                        accessibilityRole="link"
                      >
                        {`${reporterName && reporterEmail ? " · " : ""}${reporterPhone}`}
                      </Text>
                    ) : null}
                  </Text>
                ) : null,
              )}
              {/* While showing directions, keep the card short so more of
                  the route shows: who to call and where to go. */}
              {trip ? null : (
                <>
                  {detailRow("calendar-outline", "Date", created ? formatDay(created) : "Unknown")}
                  {detailRow(
                    "time-outline",
                    "Time",
                    created
                      ? `${formatTime(created)}${now !== null ? ` · ${timeAgo(created, now)}` : ""}`
                      : "Unknown",
                  )}
                  {current.incident.injuryLevel
                    ? detailRow(
                        "medkit-outline",
                        "Injury",
                        injuryLabel(current.incident.injuryLevel),
                      )
                    : null}
                  {/* Up to 500 characters: the start here, so the card doesn't
                      cover the map, and all of it under Open report. */}
                  {current.incident.description
                    ? detailRow(
                        "document-text-outline",
                        "Details",
                        current.incident.description,
                        undefined,
                        4,
                      )
                    : null}
                </>
              )}
              {detailRow("location-outline", "Location", `${address}${locationNote}`)}
            </ScrollView>

            {trip ? (
              <View style={styles.routeBox} accessibilityLiveRegion="polite">
                <View style={styles.routeIcon}>
                  {trip.stage === "locating" || trip.stage === "routing" ? (
                    <ActivityIndicator size="small" color={ROUTE_COLOR} />
                  ) : (
                    <Ionicons
                      name={
                        trip.stage === "no-location"
                          ? "locate-outline"
                          : tripRoute
                            ? "car-outline"
                            : "navigate-outline"
                      }
                      size={22}
                      color={trip.stage === "no-location" ? "#FF9500" : ROUTE_COLOR}
                    />
                  )}
                </View>
                <View style={styles.routeText}>
                  <Text style={styles.routeMain}>{tripMain}</Text>
                  <Text style={styles.routeSub}>{tripSub}</Text>
                </View>
                <TouchableOpacity
                  style={styles.routeClose}
                  onPress={stopDirections}
                  accessibilityRole="button"
                  accessibilityLabel="Hide directions"
                >
                  <Ionicons name="close" size={18} color={isDark ? "#aaa" : "#666"} />
                </TouchableOpacity>
              </View>
            ) : null}

            {selectedIds.length > 1 ? (
              <View style={styles.pager}>
                <TouchableOpacity
                  onPress={() =>
                    setSelection({
                      ids: selectedIds,
                      index: (selectedIndex - 1 + selectedIds.length) % selectedIds.length,
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Previous report here"
                >
                  <Ionicons name="chevron-back" size={20} color="#007AFF" />
                </TouchableOpacity>
                <Text style={styles.pagerText}>
                  {`${selectedIndex + 1} of ${selectedIds.length} reports here`}
                </Text>
                <TouchableOpacity
                  onPress={() =>
                    setSelection({
                      ids: selectedIds,
                      index: (selectedIndex + 1) % selectedIds.length,
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Next report here"
                >
                  <Ionicons name="chevron-forward" size={20} color="#007AFF" />
                </TouchableOpacity>
              </View>
            ) : null}

            {trip ? (
              <>
                {/* Turn-by-turn guidance is the navigation apps' job. */}
                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={styles.primaryButton}
                    onPress={() =>
                      openGoogleMapsDirections(current.coords, tripFrom).catch(() =>
                        showAlert("Error", "Could not open Google Maps."),
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Navigate with Google Maps"
                  >
                    <Ionicons name="navigate" size={16} color="#fff" />
                    <Text style={styles.primaryButtonText}>Google Maps</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryButton}
                    onPress={() =>
                      openWazeDirections(current.coords).catch(() =>
                        showAlert("Error", "Could not open Waze."),
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Navigate with Waze"
                  >
                    <Ionicons name="car-sport-outline" size={16} color="#007AFF" />
                    <Text style={styles.secondaryButtonText}>Waze</Text>
                  </TouchableOpacity>
                </View>
                <View style={[styles.cardActions, { marginTop: 8 }]}>
                  <TouchableOpacity
                    style={styles.secondaryButton}
                    onPress={() =>
                      router.push({
                        pathname: "/admin/incident-detail",
                        params: { id: current.incident.id },
                      } as any)
                    }
                  >
                    <Ionicons name="document-text-outline" size={16} color="#007AFF" />
                    <Text style={styles.secondaryButtonText}>Open report</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <View style={styles.cardActions}>
                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={() =>
                    router.push({
                      pathname: "/admin/incident-detail",
                      params: { id: current.incident.id },
                    } as any)
                  }
                >
                  <Ionicons name="document-text-outline" size={16} color="#fff" />
                  <Text style={styles.primaryButtonText}>Open report</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={() => void startDirections(current)}
                >
                  <Ionicons name="navigate-outline" size={16} color="#007AFF" />
                  <Text style={styles.secondaryButtonText}>Directions</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}
