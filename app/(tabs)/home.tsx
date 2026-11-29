import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  LatestReportCard,
  type LatestReportState,
} from "../../components/LatestReportCard";
import { WeatherWarningCard } from "../../components/WeatherWarningCard";
import { useAuth } from "../../contexts/AuthContext";
import { getLatestUserIncident } from "../../services/firestoreService";
import { showAlert } from "../../utils/crossPlatformAlert";
import { useColorScheme } from "../../utils/useColorScheme";
import {
  getRainChance,
  getWeatherWarnings,
  heatIndexC,
  HOURLY_FORECAST_QUERY,
  type WeatherWarning,
} from "../../utils/weatherWarnings";

// WMO weather codes (https://open-meteo.com/en/docs) collapsed into a small
// set of icon/label buckets - the API returns a granular code but the widget
// only has room for a short description.
const WEATHER_CODES: Record<
  number,
  { label: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  0: { label: "Clear sky", icon: "sunny-outline" },
  1: { label: "Mostly clear", icon: "partly-sunny-outline" },
  2: { label: "Partly cloudy", icon: "partly-sunny-outline" },
  3: { label: "Overcast", icon: "cloud-outline" },
  45: { label: "Foggy", icon: "cloud-outline" },
  48: { label: "Foggy", icon: "cloud-outline" },
  51: { label: "Light drizzle", icon: "rainy-outline" },
  53: { label: "Drizzle", icon: "rainy-outline" },
  55: { label: "Heavy drizzle", icon: "rainy-outline" },
  61: { label: "Light rain", icon: "rainy-outline" },
  63: { label: "Rain", icon: "rainy-outline" },
  65: { label: "Heavy rain", icon: "rainy-outline" },
  71: { label: "Light snow", icon: "snow-outline" },
  73: { label: "Snow", icon: "snow-outline" },
  75: { label: "Heavy snow", icon: "snow-outline" },
  80: { label: "Rain showers", icon: "rainy-outline" },
  81: { label: "Rain showers", icon: "rainy-outline" },
  82: { label: "Violent rain showers", icon: "rainy-outline" },
  95: { label: "Thunderstorm", icon: "thunderstorm-outline" },
  96: { label: "Thunderstorm", icon: "thunderstorm-outline" },
  99: { label: "Thunderstorm", icon: "thunderstorm-outline" },
};

function describeWeatherCode(code: number) {
  return (
    WEATHER_CODES[code] ?? { label: "Unknown", icon: "help-outline" as const }
  );
}

// Once the weather (and its warnings for the next few hours) is this old, it
// is fetched again the next time Home is shown or checked.
const WEATHER_MAX_AGE_MS = 30 * 60 * 1000;

export default function HomeScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const router = useRouter();
  const { user, userRole } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [weather, setWeather] = useState<{
    temperature: number;
    code: number;
    // Heat index (temperature plus humidity), when humidity is known.
    feelsLike: number | null;
    // Highest chance of rain in the next few hours.
    rain: ReturnType<typeof getRainChance>;
  } | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherPermissionBlocked, setWeatherPermissionBlocked] =
    useState(false);
  // Warnings for the next few hours; null hides the card (no forecast yet, or
  // it failed) so it never shows an "all clear" it can't back up.
  const [warnings, setWarnings] = useState<{
    list: WeatherWarning[];
    checkedAt: number;
  } | null>(null);
  // When the weather was last requested, for the half-hourly refresh.
  const weatherRequestedAt = useRef(0);
  const [latestReport, setLatestReport] = useState<LatestReportState>({
    status: "loading",
  });

  // `auto` is the half-hourly refresh, which nobody tapped for: it shows no
  // permission or "Turn on location?" prompts, and leaves what the card says
  // until there is a new answer.
  const fetchWeather = useCallback(async ({ auto = false } = {}) => {
    weatherRequestedAt.current = Date.now();
    let gotForecast = false;
    if (!auto) {
      setWeatherLoading(true);
      setWeatherError(null);
      setWeatherPermissionBlocked(false);
    }
    try {
      const { status, canAskAgain } = auto
        ? await Location.getForegroundPermissionsAsync()
        : await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        // On web, expo-location's polyfill only re-prompts when the browser
        // permission is still "prompt" (never asked) - once the browser
        // itself reports "denied", canAskAgain still comes back true here
        // but tapping to retry will just get "denied" again silently, since
        // JS can't reopen a browser permission prompt. There's also no OS
        // Settings app to deep-link to on web, unlike native.
        const blocked =
          Platform.OS === "web" ? status === "denied" : !canAskAgain;
        setWeatherError(
          blocked
            ? Platform.OS === "web"
              ? "Location blocked - tap for instructions"
              : "Location permission denied - tap to open Settings"
            : "Location permission needed for weather",
        );
        setWeatherPermissionBlocked(blocked);
        return;
      }

      if (!(await Location.hasServicesEnabledAsync())) {
        // On Android, pop the system "Turn on location?" dialog right away so
        // the user can switch GPS on with one tap instead of visiting Settings.
        if (Platform.OS === "android" && !auto) {
          try {
            await Location.enableNetworkProviderAsync();
          } catch {
            // User tapped "No thanks" - fall through to the message below.
          }
        }
        if (!(await Location.hasServicesEnabledAsync())) {
          setWeatherError("Turn on location services for weather");
          return;
        }
      }

      // Weather only needs a rough position, so a recent cached fix (instant,
      // works indoors) beats waiting on a fresh GPS lock, which indoors or on
      // a cold start regularly took longer than the old 10s timeout.
      let position = await Location.getLastKnownPositionAsync({
        maxAge: 30 * 60 * 1000,
        requiredAccuracy: 5000,
      });

      if (!position) {
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
          position = await Promise.race([
            Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Lowest,
            }),
            new Promise<never>((_, reject) => {
              timeoutId = setTimeout(
                () => reject(new Error("Timed out waiting for a GPS fix")),
                20000,
              );
            }),
          ]);
        } finally {
          clearTimeout(timeoutId);
        }
      }

      const url = `https://api.open-meteo.com/v1/forecast?latitude=${position.coords.latitude}&longitude=${position.coords.longitude}&current=temperature_2m,relative_humidity_2m,weather_code&${HOURLY_FORECAST_QUERY}`;

      // Android's OkHttp sometimes reuses a keep-alive connection the server
      // already closed and fails with "unexpected end of stream"; a retry
      // opens a fresh connection and almost always succeeds.
      let json: any;
      for (let attempt = 1; ; attempt++) {
        try {
          const response = await fetch(url);
          if (!response.ok)
            throw new Error(`Weather request failed (${response.status})`);
          json = await response.json();
          break;
        } catch (fetchError) {
          if (attempt >= 3) throw fetchError;
          await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
        }
      }

      const checkedAt = Date.now();
      const current = json.current;
      setWeather({
        temperature: Math.round(current.temperature_2m),
        code: current.weather_code,
        feelsLike:
          current.relative_humidity_2m != null
            ? Math.round(
                heatIndexC(current.temperature_2m, current.relative_humidity_2m),
              )
            : null,
        rain: getRainChance(json.hourly, checkedAt),
      });
      const list = getWeatherWarnings(json.hourly, checkedAt);
      setWarnings(list ? { list, checkedAt } : null);
      setWeatherError(null);
      setWeatherPermissionBlocked(false);
      gotForecast = true;
    } catch (error) {
      console.warn("Error fetching weather:", error);
      setWeatherError("Couldn't load weather");
    } finally {
      // Old warnings, and the old chance of rain, would describe hours that
      // have passed.
      if (!gotForecast) {
        setWarnings(null);
        setWeather((prev) => (prev?.rain ? { ...prev, rain: null } : prev));
      }
      setWeatherLoading(false);
    }
  }, []);

  const loadLatestReport = useCallback(async () => {
    // Signed out, or a browser refresh still restoring the sign-in.
    if (!user) {
      setLatestReport({ status: "loading" });
      return;
    }
    const result = await getLatestUserIncident(user.uid);
    if (result.success) {
      setLatestReport({ status: "ready", ...result.data });
    } else {
      // Keep what is already shown; only report a failure if nothing is.
      setLatestReport((prev) =>
        prev.status === "ready" ? prev : { status: "error" },
      );
    }
  }, [user]);

  // Tabs stay open in the background, so refresh each time Home is shown: a
  // report just sent with the + button, or a status an agency just changed,
  // shows up. The weather is fetched again once it is half an hour old -
  // checked on showing Home and each minute while it stays open - so the
  // warnings keep covering the next few hours.
  useFocusEffect(
    useCallback(() => {
      loadLatestReport();
      const refreshStaleWeather = () => {
        if (Date.now() - weatherRequestedAt.current > WEATHER_MAX_AGE_MS) {
          // Only the first one may ask for permission.
          fetchWeather({ auto: weatherRequestedAt.current > 0 });
        }
      };
      refreshStaleWeather();
      const timer = setInterval(refreshStaleWeather, 60 * 1000);
      return () => clearInterval(timer);
    }, [loadLatestReport, fetchWeather]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchWeather(), loadLatestReport()]);
    setRefreshing(false);
  };

  // The chance of rain and the warnings come from different forecast models,
  // so a low chance must not say "No rain" above a heavy-rain warning.
  const rainWarned = Boolean(
    warnings?.list.some((w) => w.kind === "rain" || w.kind === "thunderstorm"),
  );

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? "#000" : "#f5f5f5",
    },
    scrollContent: {
      paddingBottom: 20,
    },
    header: {
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: 16,
      backgroundColor: isDark ? "#1a1a1a" : "#fff",
    },
    headerTop: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    greeting: {
      fontSize: 14,
      color: isDark ? "#888" : "#666",
    },
    userName: {
      fontSize: 24,
      fontWeight: "700",
      color: isDark ? "#fff" : "#000",
      marginTop: 2,
    },
    avatarContainer: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: "#007AFF",
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: {
      color: "#fff",
      fontSize: 18,
      fontWeight: "700",
    },
    widgetRow: {
      flexDirection: "row",
      paddingHorizontal: 20,
      marginTop: 20,
      gap: 10,
    },
    widgetCard: {
      flex: 1,
      backgroundColor: isDark ? "#1a1a1a" : "#fff",
      borderRadius: 14,
      paddingVertical: 10,
      paddingHorizontal: 12,
      justifyContent: "center",
      boxShadow: "0px 1px 3px rgba(0, 0, 0, 0.1)",
    },
    dateCardMonth: {
      fontSize: 13,
      fontWeight: "700",
      color: "#7a5f4a",
      letterSpacing: 1,
    },
    dateCardDay: {
      fontSize: 20,
      fontWeight: "800",
      color: isDark ? "#fff" : "#000",
    },
    dateCardWeekday: {
      fontSize: 12,
      color: isDark ? "#888" : "#666",
      marginTop: 2,
    },
    weatherCardTop: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    weatherTemp: {
      fontSize: 20,
      fontWeight: "800",
      color: isDark ? "#fff" : "#000",
    },
    weatherLabel: {
      fontSize: 12,
      color: isDark ? "#888" : "#666",
      marginTop: 2,
    },
    weatherDetail: {
      fontSize: 12,
      color: isDark ? "#888" : "#666",
      marginTop: 1,
    },
    weatherRain: {
      color: "#007AFF",
      fontWeight: "600",
    },
    weatherErrorText: {
      fontSize: 12,
      color: isDark ? "#888" : "#666",
      marginTop: 6,
    },
    fullWidthRow: {
      paddingHorizontal: 20,
      marginTop: 10,
    },
    section: {
      paddingHorizontal: 20,
      marginTop: 24,
    },
    sectionHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 14,
    },
    sectionTitle: {
      fontSize: 18,
      fontWeight: "700",
      color: isDark ? "#fff" : "#000",
    },
  });

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#007AFF"
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <View>
              <Text style={styles.greeting}>WELCOME</Text>
              <Text style={styles.userName}>
                {userRole?.displayName || "User"}
              </Text>
            </View>
            <TouchableOpacity onPress={() => router.push("/profile")}>
              <View style={styles.avatarContainer}>
                <Text style={styles.avatarText}>
                  {getInitials(userRole?.displayName || user?.email || "U")}
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* DASHBOARD */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>DASHBOARD</Text>
          </View>
        </View>

        {/* Date & Weather */}
        <View style={styles.widgetRow}>
          <View style={styles.widgetCard}>
            <Text style={styles.dateCardDay}>
              <Text style={styles.dateCardMonth}>
                {new Date()
                  .toLocaleDateString("en-US", { month: "short" })
                  .toUpperCase()}{" "}
              </Text>
              {new Date().getDate()}
            </Text>
            <Text style={styles.dateCardWeekday}>
              {new Date().toLocaleDateString("en-US", { weekday: "long" })}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.widgetCard}
            activeOpacity={weatherLoading || weather ? 1 : 0.6}
            disabled={weatherLoading || !!weather}
            onPress={() => {
              if (!weatherPermissionBlocked) {
                fetchWeather();
                return;
              }
              if (Platform.OS === "web") {
                showAlert(
                  "Location Blocked",
                  "Your browser has blocked location for this site. Click the lock/site-info icon next to the address bar, set Location to Allow, then reload the page.",
                );
                return;
              }
              Linking.openSettings();
            }}
          >
            {weatherLoading ? (
              <ActivityIndicator size="small" color="#007AFF" />
            ) : weather ? (
              <>
                <View style={styles.weatherCardTop}>
                  <Text style={styles.weatherTemp}>
                    {weather.temperature}°C
                  </Text>
                  <Ionicons
                    name={describeWeatherCode(weather.code).icon}
                    size={22}
                    color="#007AFF"
                  />
                </View>
                <Text style={styles.weatherLabel}>
                  {describeWeatherCode(weather.code).label}
                </Text>
                {weather.feelsLike != null ? (
                  <Text style={styles.weatherDetail}>
                    Feels like {weather.feelsLike}°C
                  </Text>
                ) : null}
                {weather.rain ? (
                  <Text
                    style={[
                      styles.weatherDetail,
                      (weather.rain.likely || rainWarned) && styles.weatherRain,
                    ]}
                  >
                    {weather.rain.likely
                      ? `Rain ${weather.rain.percent}% by ${new Date(
                          weather.rain.at,
                        )
                          .toLocaleTimeString("en-US", { hour: "numeric" })
                          .replace(/\s/g, " ")}`
                      : rainWarned
                        ? "Rain possible"
                        : "No rain expected"}
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                <Ionicons name="cloud-offline-outline" size={22} color="#888" />
                <Text style={styles.weatherErrorText}>{weatherError}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {warnings && (
          <View style={styles.fullWidthRow}>
            <WeatherWarningCard
              warnings={warnings.list}
              checkedAt={warnings.checkedAt}
              isDark={isDark}
            />
          </View>
        )}

        {/* MY LATEST REPORT */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>MY LATEST REPORT</Text>
          </View>
          <LatestReportCard
            state={latestReport}
            isDark={isDark}
            onOpenReports={() => router.navigate("/my-reports")}
          />
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}
