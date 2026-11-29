import { Ionicons } from "@expo/vector-icons";
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from "react-native";
import type { IncidentLevel } from "../constants/incidentLevels";

// "High level" with a flag, on the admin pages.
export function IncidentLevelBadge({
  level,
  isDark,
  style,
}: {
  level: IncidentLevel;
  isDark: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const color = isDark ? level.darkColor : level.color;
  return (
    <View
      style={[styles.badge, { backgroundColor: `${color}1F`, borderColor: color }, style]}
    >
      <Ionicons name="flag" size={11} color={color} />
      <Text style={[styles.text, { color }]}>{level.label} level</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  text: {
    fontSize: 11,
    fontWeight: "700",
  },
});
