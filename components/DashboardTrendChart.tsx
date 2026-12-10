import { useState } from "react";
import { type LayoutChangeEvent, StyleSheet, Text, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Stop,
} from "react-native-svg";
import { adminColors } from "../constants/adminColors";
import type { TrendPoint } from "./IncidentTrendChart";

// The admin dashboard's "incidents over the last 14 days" chart: a smooth
// line with a dot per day, a soft fill under it, whole-number gridlines and a
// date under every point (every second or third one on narrow screens).
// Touch or click and drag across it to read a day's count.

const PLOT_HEIGHT = 130;
const TOP = 10;
const BOTTOM = 8;
const AXIS_WIDTH = 24;
// Room at either end, so the first and last date labels aren't cut off.
const EDGE = 18;
const LABEL_WIDTH = 48;
// Labels closer together than this would run into each other.
const MIN_LABEL_GAP = 46;

type Point = { x: number; y: number };

/**
 * A smooth curve through the points that never swings past them (monotone
 * cubic), so a day with no incidents never dips below zero.
 */
function smoothPath(points: Point[]) {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M${points[0].x},${points[0].y}`;
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    slopes.push((points[i + 1].y - points[i].y) / (points[i + 1].x - points[i].x));
  }
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === n - 1) return slopes[n - 2];
    return slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  });
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / slopes[i];
    const b = tangents[i + 1] / slopes[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      tangents[i] = k * a * slopes[i];
      tangents[i + 1] = k * b * slopes[i];
    }
  }
  let d = `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p = points[i];
    const q = points[i + 1];
    const h = (q.x - p.x) / 3;
    d +=
      ` C${(p.x + h).toFixed(1)},${(p.y + h * tangents[i]).toFixed(1)}` +
      ` ${(q.x - h).toFixed(1)},${(q.y - h * tangents[i + 1]).toFixed(1)}` +
      ` ${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  }
  return d;
}

export default function DashboardTrendChart({
  data,
  isDark,
}: {
  data: TrendPoint[];
  isDark: boolean;
}) {
  const colors = adminColors(isDark);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  const onLayout = (event: LayoutChangeEvent) =>
    setWidth(event.nativeEvent.layout.width);

  // Whole-number steps, four of them: 0-4 for a quiet fortnight, 0-8,
  // 0-12... for busier ones.
  const max = Math.max(0, ...data.map((d) => d.value));
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((k) => k * step);

  const left = AXIS_WIDTH + EDGE;
  const right = Math.max(left + 1, width - EDGE);
  const spacing = data.length > 1 ? (right - left) / (data.length - 1) : 0;
  const yOf = (value: number) =>
    TOP + (1 - value / top) * (PLOT_HEIGHT - TOP - BOTTOM);
  const points = data.map((d, i) => ({
    x: data.length > 1 ? left + i * spacing : (left + right) / 2,
    y: yOf(d.value),
  }));
  const line = smoothPath(points);
  const baseline = yOf(0);
  const area =
    points.length > 1
      ? `${line} L${points[points.length - 1].x.toFixed(1)},${baseline} L${points[0].x.toFixed(1)},${baseline} Z`
      : "";
  // Every label, or every second or third, always ending on today.
  const labelEvery = spacing > 0 ? Math.ceil(MIN_LABEL_GAP / spacing) : 1;

  const pick = (x: number) => {
    if (spacing === 0 || data.length === 0) return;
    const index = Math.round((x - left) / spacing);
    setActive(Math.min(Math.max(index, 0), data.length - 1));
  };

  const activePoint = active !== null ? points[active] : null;
  const activeData = active !== null ? data[active] : null;

  return (
    <View>
      <View
        onLayout={onLayout}
        style={styles.plot}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        onResponderRelease={() => setActive(null)}
        onResponderTerminate={() => setActive(null)}
        accessible
        accessibilityLabel={`Incidents per day: ${data
          .map((d) => `${d.label} ${d.value}`)
          .join(", ")}`}
      >
        {width > 0 ? (
          <Svg width={width} height={PLOT_HEIGHT}>
            <Defs>
              <LinearGradient id="dashboardTrendFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.line} stopOpacity={0.22} />
                <Stop offset="1" stopColor={colors.line} stopOpacity={0.02} />
              </LinearGradient>
            </Defs>
            {ticks.map((tick) => (
              <Line
                key={tick}
                x1={AXIS_WIDTH}
                y1={yOf(tick)}
                x2={width}
                y2={yOf(tick)}
                stroke={colors.grid}
                strokeWidth={1}
                strokeDasharray={tick === 0 ? undefined : "4 4"}
              />
            ))}
            {area ? <Path d={area} fill="url(#dashboardTrendFill)" /> : null}
            <Path
              d={line}
              stroke={colors.line}
              strokeWidth={2.5}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {activePoint ? (
              <Line
                x1={activePoint.x}
                y1={TOP}
                x2={activePoint.x}
                y2={baseline}
                stroke={colors.grid}
                strokeWidth={1}
              />
            ) : null}
            {points.map((p, i) => (
              <Circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={i === active ? 5.5 : 4}
                fill={colors.line}
                stroke={colors.card}
                strokeWidth={1.5}
              />
            ))}
          </Svg>
        ) : null}

        {/* The scale, left of the plot. */}
        {width > 0
          ? ticks.map((tick) => (
              <Text
                key={tick}
                style={[styles.yLabel, { top: yOf(tick) - 7, color: colors.muted }]}
              >
                {tick}
              </Text>
            ))
          : null}

        {activePoint && activeData ? (
          <View
            pointerEvents="none"
            style={[
              styles.tooltip,
              {
                left: Math.min(Math.max(activePoint.x - 60, 0), width - 120),
                top: Math.max(activePoint.y - 46, 0),
              },
            ]}
          >
            <Text style={styles.tooltipText}>
              {activeData.label}: {activeData.value}{" "}
              {activeData.value === 1 ? "incident" : "incidents"}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.xAxis}>
        {width > 0
          ? data.map((d, i) =>
              (data.length - 1 - i) % labelEvery === 0 ? (
                <Text
                  key={d.label}
                  numberOfLines={1}
                  style={[
                    styles.xLabel,
                    { left: points[i].x - LABEL_WIDTH / 2, color: colors.muted },
                  ]}
                >
                  {d.label}
                </Text>
              ) : null,
            )
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: {
    height: PLOT_HEIGHT,
  },
  yLabel: {
    position: "absolute",
    left: 0,
    width: AXIS_WIDTH - 8,
    textAlign: "right",
    fontSize: 11,
  },
  xAxis: {
    height: 18,
    marginTop: 4,
  },
  xLabel: {
    position: "absolute",
    width: LABEL_WIDTH,
    textAlign: "center",
    fontSize: 11,
  },
  tooltip: {
    position: "absolute",
    width: 120,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    alignItems: "center",
    backgroundColor: "#0f172a",
  },
  tooltipText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "600",
  },
});
