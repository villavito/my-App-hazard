import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { dashboardColors } from "../constants/dashboardColors";
import {
  WARNING_HOURS,
  type WarningLevel,
  type WeatherWarning,
} from "../utils/weatherWarnings";

const LEVEL_COLORS: Record<WarningLevel, { color: string; tint: string }> = {
  yellow: { color: "#D4A800", tint: "rgba(255, 204, 0, 0.16)" },
  orange: { color: "#FF9500", tint: "rgba(255, 149, 0, 0.14)" },
  red: { color: "#FF3B30", tint: "rgba(255, 59, 48, 0.12)" },
};

const ICONS: Record<WeatherWarning["kind"], keyof typeof Ionicons.glyphMap> = {
  thunderstorm: "thunderstorm-outline",
  rain: "rainy-outline",
  heat: "thermometer-outline",
};

// "within the hour" or "around 3 PM", joined with no-break spaces so a narrow
// screen wraps the whole phrase instead of leaving "PM" on a line of its own.
function whenText(at: number, checkedAt: number) {
  const text =
    at - checkedAt <= 3600 * 1000
      ? "within the hour"
      : `around ${new Date(at).toLocaleTimeString("en-US", { hour: "numeric" })}`;
  return text.replace(/\s/g, " ");
}

type Props = {
  warnings: WeatherWarning[];
  // When the forecast was fetched (ms), which "within the hour" counts from.
  checkedAt: number;
  isDark: boolean;
};

// The Home screen's weather warnings for the next few hours, or an all-clear.
export function WeatherWarningCard({ warnings, checkedAt, isDark }: Props) {
  const colors = dashboardColors(isDark);
  const textColor = colors.text;
  const mutedColor = colors.muted;
  const cardStyle = [
    styles.card,
    { backgroundColor: colors.card, borderColor: colors.border },
  ];

  if (warnings.length === 0) {
    return (
      <View style={cardStyle}>
        <View style={styles.clearRow}>
          <View
            style={[styles.clearIcon, { backgroundColor: colors.successTint }]}
          >
            <Ionicons
              name="checkmark-circle-outline"
              size={20}
              color={colors.success}
            />
          </View>
          <View style={styles.rowText}>
            <Text style={[styles.clearTitle, { color: textColor }]}>
              No weather warnings
            </Text>
            <Text style={[styles.clearDetail, { color: mutedColor }]}>
              No storm, heavy rain or extreme heat expected in the next{" "}
              {WARNING_HOURS} hours.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={cardStyle}>
      {warnings.map((warning) => {
        const { color, tint } = LEVEL_COLORS[warning.level];
        return (
          <View
            key={warning.kind}
            style={[
              styles.row,
              styles.warningRow,
              { backgroundColor: tint, borderLeftColor: color },
            ]}
          >
            <Ionicons name={ICONS[warning.kind]} size={24} color={color} />
            <View style={styles.rowText}>
              <Text style={[styles.title, { color: textColor }]}>
                {warning.title} {whenText(warning.at, checkedAt)}
              </Text>
              <Text style={[styles.detail, { color: mutedColor }]}>
                {warning.advice}
              </Text>
            </View>
          </View>
        );
      })}
      <Text style={[styles.footer, { color: mutedColor }]}>
        Weather forecast for the next {WARNING_HOURS} hours
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  clearRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  clearIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  clearTitle: {
    fontSize: 16,
    fontWeight: "700",
  },
  clearDetail: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  warningRow: {
    borderRadius: 10,
    borderLeftWidth: 4,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  rowText: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: "700",
  },
  detail: {
    fontSize: 13,
    marginTop: 2,
  },
  footer: {
    fontSize: 11,
  },
});
