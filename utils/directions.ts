import * as Location from "expo-location";
import { Linking, Platform } from "react-native";
import { type Coordinates, OSM_REQUEST_HEADERS } from "./location";

// Directions for responders on the admin Incident Map: where the admin is,
// the road route from there to a report, and handing off to a navigation
// app for turn-by-turn guidance.

export type DrivingRoute = {
  /** Meters along the roads. */
  distance: number;
  /** Seconds of driving, without traffic. */
  duration: number;
  /** The roads to follow, from start to end. */
  path: Coordinates[];
};

export type DevicePosition =
  | { ok: true; coords: Coordinates; accuracy: number | null }
  | { ok: false; reason: "denied" | "unavailable" };

// OpenStreetMap's own car routing (run by FOSSGIS, the one openstreetmap.org
// uses): free, with no account or key. Its policy allows light use like
// this - one request per tap - from an identified app.
const ROUTING_URL =
  "https://routing.openstreetmap.de/routed-car/route/v1/driving";
const ROUTE_TIMEOUT_MS = 15000;
const POSITION_TIMEOUT_MS = 20000;

/** What came back for a road route: one, none, or no answer at all. */
export type DrivingRouteResult =
  | { ok: true; route: DrivingRoute }
  | { ok: false; reason: "no-route" | "failed" };

/** A fresh GPS fix on a phone, given up on after POSITION_TIMEOUT_MS. */
async function currentPosition() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
        mayShowUserSettingsDialog: true,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Timed out waiting for a GPS fix")),
          POSITION_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * This device's position now. Quicker than getPreciseLocation (which waits
 * for GPS to settle, for reports): a start point for a drive needn't be
 * exact.
 */
export async function getDevicePosition(): Promise<DevicePosition> {
  if (Platform.OS === "web") {
    const geolocation =
      typeof navigator !== "undefined" ? navigator.geolocation : undefined;
    if (!geolocation) return { ok: false, reason: "unavailable" };
    return new Promise((resolve) => {
      geolocation.getCurrentPosition(
        ({ coords }) =>
          resolve({
            ok: true,
            coords: { latitude: coords.latitude, longitude: coords.longitude },
            accuracy: coords.accuracy > 0 ? coords.accuracy : null,
          }),
        (error) =>
          resolve({
            ok: false,
            reason:
              error.code === error.PERMISSION_DENIED ? "denied" : "unavailable",
          }),
        // A fresh fix: a cached one could be the rough position some other
        // page asked for.
        { enableHighAccuracy: true, maximumAge: 0, timeout: POSITION_TIMEOUT_MS },
      );
    });
  }

  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return { ok: false, reason: "denied" };
    const recent = await Location.getLastKnownPositionAsync({
      maxAge: 2 * 60 * 1000,
      requiredAccuracy: 200,
    }).catch(() => null);
    const position =
      recent ??
      (await currentPosition());
    const { latitude, longitude, accuracy } = position.coords;
    return {
      ok: true,
      coords: { latitude, longitude },
      accuracy: typeof accuracy === "number" && accuracy > 0 ? accuracy : null,
    };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

// How the router says there is no road between (or near) the two points. It
// sends these with an HTTP 400, so they must be told apart from real errors.
const NO_ROUTE_CODES = new Set(["NoRoute", "NoSegment"]);

/** The fastest road route by car. */
export async function fetchDrivingRoute(
  from: Coordinates,
  to: Coordinates,
): Promise<DrivingRouteResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ROUTE_TIMEOUT_MS);
  try {
    const url =
      `${ROUTING_URL}/${from.longitude},${from.latitude};${to.longitude},${to.latitude}` +
      "?overview=full&geometries=geojson&steps=false";
    const response = await fetch(url, {
      headers: OSM_REQUEST_HEADERS,
      signal: controller.signal,
    });
    const data = await response.json();
    if (NO_ROUTE_CODES.has(data?.code)) return { ok: false, reason: "no-route" };
    const route = response.ok && data?.code === "Ok" ? data.routes?.[0] : null;
    const points: unknown = route?.geometry?.coordinates;
    if (
      !route ||
      typeof route.distance !== "number" ||
      typeof route.duration !== "number" ||
      !Array.isArray(points) ||
      points.length < 2
    ) {
      return { ok: false, reason: "failed" };
    }
    return {
      ok: true,
      route: {
        distance: route.distance,
        duration: route.duration,
        path: points.map(([longitude, latitude]: [number, number]) => ({
          latitude,
          longitude,
        })),
      },
    };
  } catch (error) {
    console.warn("Couldn't get a driving route:", error);
    return { ok: false, reason: "failed" };
  } finally {
    clearTimeout(timer);
  }
}

/** Meters between two points as the crow flies. */
export function straightLineDistance(a: Coordinates, b: Coordinates) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) *
      Math.cos(toRad(b.latitude)) *
      Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "4 min", "1 hr 5 min". */
export function formatDriveTime(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/**
 * Turn-by-turn driving directions in Google Maps: the app on a phone that
 * has it (starting navigation from the phone's live position), the website
 * otherwise (starting from `from`, when known).
 */
export async function openGoogleMapsDirections(
  to: Coordinates,
  from?: Coordinates | null,
) {
  const params = [
    "api=1",
    `destination=${to.latitude},${to.longitude}`,
    "travelmode=driving",
  ];
  if (Platform.OS === "web") {
    if (from) params.push(`origin=${from.latitude},${from.longitude}`);
  } else {
    params.push("dir_action=navigate");
  }
  await Linking.openURL(`https://www.google.com/maps/dir/?${params.join("&")}`);
}

/** Turn-by-turn driving directions in Waze (the app, or its website). */
export async function openWazeDirections(to: Coordinates) {
  await Linking.openURL(
    `https://waze.com/ul?ll=${to.latitude},${to.longitude}&navigate=yes`,
  );
}
