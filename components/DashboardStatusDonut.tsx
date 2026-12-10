import { useState } from "react";
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Circle } from "react-native-svg";
import { adminColors } from "../constants/adminColors";

export type StatusCount = {
  key: string;
  label: string;
  value: number;
  color: string;
};

const SIZE = 150;
const STROKE = 24;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
// A thin gap between slices, in the card's colour.
const GAP = 3;
// Below this width the legend goes under the ring instead of beside it.
const SIDE_BY_SIDE = 330;

// The admin dashboard's "incidents by status": a ring with the total in the
// middle, and per status its count, share and a bar. Tapping a status opens
// the list of those reports.
export default function DashboardStatusDonut({
  data,
  isDark,
  onSelect,
}: {
  data: StatusCount[];
  isDark: boolean;
  onSelect?: (key: string) => void;
}) {
  const colors = adminColors(isDark);
  const [width, setWidth] = useState(0);
  const onLayout = (event: LayoutChangeEvent) =>
    setWidth(event.nativeEvent.layout.width);

  const total = data.reduce((sum, s) => sum + s.value, 0);
  const shown = data.filter((s) => s.value > 0);
  // Where each slice starts along the ring.
  const starts = shown.map((_, i) =>
    shown.slice(0, i).reduce((sum, s) => sum + (s.value / total) * CIRCUMFERENCE, 0),
  );
  const percent = (value: number) =>
    total === 0 ? "0%" : `${Math.round((value / total) * 1000) / 10}%`;
  const sideBySide = width === 0 || width >= SIDE_BY_SIDE;

  return (
    <View
      onLayout={onLayout}
      style={[styles.wrap, sideBySide ? styles.row : styles.column]}
    >
      <View style={styles.ring}>
        <Svg width={SIZE} height={SIZE}>
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            stroke={colors.track}
            strokeWidth={STROKE}
            fill="none"
          />
          {shown.map((slice, i) => {
            const length =
              shown.length === 1
                ? CIRCUMFERENCE
                : Math.max((slice.value / total) * CIRCUMFERENCE - GAP, 0);
            return (
              <Circle
                key={slice.key}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                stroke={slice.color}
                strokeWidth={STROKE}
                strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
                strokeDashoffset={-starts[i]}
                fill="none"
                // Plain SVG transform (start at 12 o'clock): the rotation
                // props break react-native-svg on the web.
                transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
              />
            );
          })}
        </Svg>
        <View style={styles.center} pointerEvents="none">
          <Text style={[styles.total, { color: colors.text }]}>{total}</Text>
          <Text style={[styles.totalCaption, { color: colors.body }]}>
            Total Incidents
          </Text>
        </View>
      </View>

      <View style={[styles.legend, !sideBySide && styles.legendFull]}>
        {data.map((slice) => (
          <Pressable
            key={slice.key}
            onPress={() => onSelect?.(slice.key)}
            style={({ pressed }) => [styles.legendRow, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityLabel={`${slice.label}: ${slice.value} incidents, ${percent(slice.value)}. Open the list.`}
          >
            <View style={styles.legendTop}>
              <View style={[styles.dot, { backgroundColor: slice.color }]} />
              <Text style={[styles.legendLabel, { color: colors.text }]}>
                {slice.label}
              </Text>
            </View>
            <View style={styles.legendNumbers}>
              <Text style={[styles.legendCount, { color: colors.body }]}>
                {slice.value} {slice.value === 1 ? "Incident" : "Incidents"}
              </Text>
              <Text style={[styles.legendPercent, { color: colors.muted }]}>
                {percent(slice.value)}
              </Text>
            </View>
            <View style={[styles.bar, { backgroundColor: colors.track }]}>
              <View
                style={[
                  styles.barFill,
                  {
                    backgroundColor: slice.color,
                    width: total === 0 ? 0 : `${(slice.value / total) * 100}%`,
                  },
                ]}
              />
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 20,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  column: {
    alignItems: "center",
  },
  ring: {
    width: SIZE,
    height: SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    position: "absolute",
    alignItems: "center",
  },
  total: {
    fontSize: 28,
    fontWeight: "700",
  },
  totalCaption: {
    fontSize: 11,
    marginTop: 2,
  },
  legend: {
    flex: 1,
    gap: 12,
  },
  legendFull: {
    alignSelf: "stretch",
    flex: 0,
  },
  legendRow: {
    gap: 4,
  },
  legendTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendLabel: {
    fontSize: 13,
    fontWeight: "700",
  },
  legendNumbers: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    paddingLeft: 17,
  },
  legendCount: {
    fontSize: 12,
  },
  legendPercent: {
    fontSize: 12,
  },
  bar: {
    height: 6,
    borderRadius: 3,
    marginLeft: 17,
    overflow: "hidden",
  },
  barFill: {
    height: 6,
    borderRadius: 3,
  },
});
