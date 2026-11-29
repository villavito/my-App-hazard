import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AGENCY_COLORS } from "../../constants/agencies";
import { IncidentVideoPlayer } from "../../components/IncidentVideoPlayer";
import { injuryLabel } from "../../constants/injuryLevels";
import { useAuth } from "../../contexts/AuthContext";
import { deleteIncidentReport, getUserIncidents } from "../../services/firestoreService";
import { showAlert } from "../../utils/crossPlatformAlert";
import {
  reportStatusColor,
  reportStatusLabel,
  reportTitle,
} from "../../utils/reportDisplay";
import { useColorScheme } from "../../utils/useColorScheme";

type MyIncident = {
  id: string;
  situation?: string;
  description?: string;
  injuryLevel?: string;
  category?: string;
  location?: string;
  status?: string;
  involvedAgency?: string;
  videoUrl?: string;
  createdAt?: { toDate: () => Date };
};

function formatReportDate(createdAt?: { toDate: () => Date }) {
  if (!createdAt?.toDate) return "Unknown date";
  return createdAt.toDate().toLocaleString();
}

export default function MyReportsScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const { user, loading: authLoading } = useAuth();
  const [reports, setReports] = useState<MyIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedVideoUrl, setSelectedVideoUrl] = useState<string | null>(null);

  const fetchReports = useCallback(async () => {
    // While a browser refresh is still restoring the sign-in, keep the
    // spinner rather than flashing "no reports yet".
    if (!user) {
      if (!authLoading) setLoading(false);
      return;
    }
    const result = await getUserIncidents(user.uid);
    if (result.success && result.data) {
      setReports(result.data as MyIncident[]);
    }
    setLoading(false);
  }, [user, authLoading]);

  // A tab stays open in the background, so reload each time it is shown:
  // a report just submitted, or a status an agency just changed, shows up.
  useFocusEffect(
    useCallback(() => {
      fetchReports();
    }, [fetchReports]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchReports();
    setRefreshing(false);
  };

  const removeReport = async (id: string) => {
    setReports((prev) => prev.filter((r) => r.id !== id));
    const result = await deleteIncidentReport(id);
    if (!result.success) {
      // It still exists - show the real list again instead of hiding it.
      if (user) {
        const fresh = await getUserIncidents(user.uid);
        if (fresh.success && fresh.data) setReports(fresh.data as MyIncident[]);
      }
      showAlert("Delete Failed", "Couldn't delete this report. Please try again.");
    }
  };

  const handleLongPress = (item: MyIncident) => {
    showAlert(
      "Delete Report",
      "Are you sure you want to delete this incident report? This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => void removeReport(item.id),
        },
      ],
    );
  };

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? "#000" : "#f5f5f5",
    },
    header: {
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: 12,
      backgroundColor: isDark ? "#1a1a1a" : "#fff",
    },
    headerTitle: {
      fontSize: 28,
      fontWeight: "700",
      color: isDark ? "#fff" : "#000",
    },
    headerSubtitle: {
      fontSize: 14,
      color: isDark ? "#888" : "#666",
      marginTop: 4,
    },
    listContent: {
      padding: 16,
    },
    loadingContainer: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
    },
    emptyContainer: {
      alignItems: "center",
      paddingTop: 60,
    },
    emptyText: {
      fontSize: 16,
      color: isDark ? "#888" : "#666",
      marginTop: 12,
    },
    card: {
      backgroundColor: isDark ? "#1a1a1a" : "#fff",
      borderRadius: 14,
      padding: 14,
      marginBottom: 12,
      boxShadow: "0px 1px 4px rgba(0, 0, 0, 0.08)",
    },
    cardHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      marginBottom: 6,
    },
    cardTitle: {
      fontSize: 15,
      fontWeight: "600",
      color: isDark ? "#fff" : "#000",
      flex: 1,
      marginRight: 8,
    },
    badges: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    agencyTag: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
    },
    agencyTagText: {
      color: "#fff",
      fontSize: 10,
      fontWeight: "700",
    },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
    },
    statusText: {
      color: "#fff",
      fontSize: 10,
      fontWeight: "700",
      textTransform: "uppercase",
    },
    meta: {
      fontSize: 12,
      color: isDark ? "#888" : "#666",
      marginTop: 2,
    },
    videoButton: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 6,
      marginTop: 10,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: isDark ? "#2a2a4e" : "#e8f0fe",
    },
    videoButtonText: {
      color: "#007AFF",
      fontSize: 13,
      fontWeight: "600",
    },
    videoModal: {
      flex: 1,
      justifyContent: "center",
      padding: 16,
      backgroundColor: "rgba(0,0,0,0.9)",
    },
    videoModalClose: {
      alignSelf: "flex-end",
      padding: 10,
      marginBottom: 8,
    },
    videoPlayer: {
      width: "100%",
      aspectRatio: 16 / 9,
      backgroundColor: "#000",
    },
  });

  const renderItem = ({ item }: { item: MyIncident }) => (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.8}
      onLongPress={() => handleLongPress(item)}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>{reportTitle(item)}</Text>
        <View style={styles.badges}>
          {item.involvedAgency && (
            <View
              style={[
                styles.agencyTag,
                { backgroundColor: AGENCY_COLORS[item.involvedAgency as keyof typeof AGENCY_COLORS] || "#999" },
              ]}
            >
              <Text style={styles.agencyTagText}>{item.involvedAgency}</Text>
            </View>
          )}
          <View style={[styles.statusBadge, { backgroundColor: reportStatusColor(item.status) }]}>
            <Text style={styles.statusText}>{reportStatusLabel(item.status)}</Text>
          </View>
        </View>
      </View>
      {item.injuryLevel ? (
        <Text style={styles.meta}>Injury: {injuryLabel(item.injuryLevel)}</Text>
      ) : null}
      {/* Without a category the title already shows the description. */}
      {item.category && item.description ? (
        <Text style={styles.meta} numberOfLines={3}>
          Details: {item.description}
        </Text>
      ) : null}
      <Text style={styles.meta}>Location: {item.location || "Not provided"}</Text>
      <Text style={styles.meta}>Submitted: {formatReportDate(item.createdAt)}</Text>
      {item.videoUrl ? (
        <TouchableOpacity
          style={styles.videoButton}
          onPress={() => setSelectedVideoUrl(item.videoUrl ?? null)}
          accessibilityRole="button"
          accessibilityLabel="Preview incident video"
        >
          <Ionicons name="play-circle-outline" size={18} color="#007AFF" />
          <Text style={styles.videoButtonText}>Preview video</Text>
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Reports</Text>
        <Text style={styles.headerSubtitle}>My Incident History Report</Text>
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      ) : (
        <FlatList
          data={reports}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#007AFF" />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="document-text-outline" size={48} color={isDark ? "#555" : "#ccc"} />
              <Text style={styles.emptyText}>You haven&apos;t submitted any reports yet</Text>
            </View>
          }
        />
      )}
      <Modal
        visible={selectedVideoUrl !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setSelectedVideoUrl(null)}
      >
        <View style={styles.videoModal}>
          <TouchableOpacity
            style={styles.videoModalClose}
            onPress={() => setSelectedVideoUrl(null)}
            accessibilityRole="button"
            accessibilityLabel="Close video preview"
          >
            <Ionicons name="close" size={28} color="#fff" />
          </TouchableOpacity>
          {selectedVideoUrl ? (
            <IncidentVideoPlayer
              uri={selectedVideoUrl}
              style={styles.videoPlayer}
              contentFit="contain"
            />
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
}
