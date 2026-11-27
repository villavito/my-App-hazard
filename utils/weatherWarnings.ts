// Weather warnings for the Home screen, worked out from Open-Meteo's hourly
// forecast (free, no key or sign-up). The thresholds follow PAGASA's public
// scales, so the colours mean what people in the Philippines already expect:
// - Rain: PAGASA's rainfall warnings - yellow 7.5-15 mm in an hour, orange
//   15-30 mm, red over 30 mm.
// - Heat: PAGASA's heat index scale - "danger" from 42°C, "extreme danger"
//   from 52°C. Its lower "extreme caution" band (33-41°C) is left out on
//   purpose: it covers most sunny afternoons here, and a warning that shows
//   every day soon stops being read.
// They come from a forecast model, not from PAGASA, so the Home card calls
// them a forecast rather than presenting them as official warnings.

export type WarningLevel = "yellow" | "orange" | "red";

export type WeatherWarning = {
  kind: "thunderstorm" | "rain" | "heat";
  level: WarningLevel;
  title: string;
  advice: string;
  // When it is expected (the forecast hour), in ms since 1970.
  at: number;
};

// The `hourly` block of an Open-Meteo forecast fetched with
// timeformat=unixtime (so `time` is in seconds). Any value may be null where
// the model has no data.
export type HourlyForecast = {
  time?: number[];
  temperature_2m?: (number | null)[];
  relative_humidity_2m?: (number | null)[];
  precipitation?: (number | null)[];
  weather_code?: (number | null)[];
  precipitation_probability?: (number | null)[];
};

// How far ahead the warnings look.
export const WARNING_HOURS = 6;

// Query string for the forecast request. Two days, so a window that runs past
// midnight still has its hours.
export const HOURLY_FORECAST_QUERY =
  "hourly=temperature_2m,relative_humidity_2m,precipitation,weather_code,precipitation_probability" +
  "&forecast_days=2&timeformat=unixtime";

// Below this chance the card just says rain isn't expected.
const RAIN_CHANCE_SHOWN = 20;

// The highest chance of rain (%) in the next `hours` and the hour it's for.
// `likely` is false when it stays under RAIN_CHANCE_SHOWN. Null when the
// forecast has no chances for that window.
export function getRainChance(
  hourly: HourlyForecast | null | undefined,
  now: number,
  hours: number = WARNING_HOURS,
): { percent: number; at: number; likely: boolean } | null {
  const times = hourly?.time;
  const chances = hourly?.precipitation_probability;
  if (!times?.length || !chances) return null;
  const end = now + hours * 3600 * 1000;
  let best: { percent: number; at: number } | null = null;
  for (let i = 0; i < times.length; i++) {
    const at = times[i] * 1000;
    const percent = chances[i];
    if (at <= now || at > end || percent == null) continue;
    if (!best || percent > best.percent) best = { percent, at };
  }
  return best ? { ...best, likely: best.percent >= RAIN_CHANCE_SHOWN } : null;
}

const LEVEL_RANK: Record<WarningLevel, number> = { yellow: 1, orange: 2, red: 3 };

// WMO weather codes: thunderstorm (95), with hail (96, 99).
const THUNDERSTORM_CODES = new Set([95, 96, 99]);
// WMO weather codes: heavy rain (65), violent rain showers (82).
const HEAVY_RAIN_CODES = new Set([65, 82]);

const RAIN_TITLES: Record<WarningLevel, string> = {
  yellow: "Heavy rain expected",
  orange: "Intense rain expected",
  red: "Torrential rain expected",
};

function rainLevel(
  mm: number | null | undefined,
  code: number | null | undefined,
): WarningLevel | null {
  if (mm != null) {
    if (mm > 30) return "red";
    if (mm >= 15) return "orange";
    if (mm >= 7.5) return "yellow";
  }
  return code != null && HEAVY_RAIN_CODES.has(code) ? "yellow" : null;
}

// Heat index - how hot it feels once humidity is counted - in °C, using the
// US National Weather Service formula, the same index PAGASA publishes.
export function heatIndexC(tempC: number, humidity: number): number {
  const t = (tempC * 9) / 5 + 32;
  const rh = humidity;
  let hi = 0.5 * (t + 61 + (t - 68) * 1.2 + rh * 0.094);
  if ((hi + t) / 2 >= 80) {
    hi =
      -42.379 +
      2.04901523 * t +
      10.14333127 * rh -
      0.22475541 * t * rh -
      0.00683783 * t * t -
      0.05481717 * rh * rh +
      0.00122874 * t * t * rh +
      0.00085282 * t * rh * rh -
      0.00000199 * t * t * rh * rh;
    if (rh < 13 && t >= 80 && t <= 112) {
      hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
    } else if (rh > 85 && t >= 80 && t <= 87) {
      hi += ((rh - 85) / 10) * ((87 - t) / 5);
    }
  }
  return ((hi - 32) * 5) / 9;
}

// The warnings for the next `hours` after `now` (ms), most serious first.
// An empty list means the forecast was checked and nothing is expected; null
// means there was no forecast for that window, so nothing can be said - the
// card must not claim "all clear" then.
export function getWeatherWarnings(
  hourly: HourlyForecast | null | undefined,
  now: number,
  hours: number = WARNING_HOURS,
): WeatherWarning[] | null {
  const times = hourly?.time;
  if (!hourly || !times?.length) return null;

  const end = now + hours * 3600 * 1000;
  let hoursChecked = 0;
  let stormAt: number | null = null;
  let rain: { level: WarningLevel; at: number } | null = null;
  let heat: { feelsLike: number; at: number } | null = null;

  for (let i = 0; i < times.length; i++) {
    const at = times[i] * 1000;
    // Rain and the weather code at a given time describe the hour leading up
    // to it, so the first time after "now" already covers the coming hour.
    if (at <= now || at > end) continue;
    hoursChecked++;

    const code = hourly.weather_code?.[i];
    if (stormAt === null && code != null && THUNDERSTORM_CODES.has(code)) {
      stormAt = at;
    }

    const level = rainLevel(hourly.precipitation?.[i], code);
    if (level && (!rain || LEVEL_RANK[level] > LEVEL_RANK[rain.level])) {
      rain = { level, at };
    }

    const temp = hourly.temperature_2m?.[i];
    const humidity = hourly.relative_humidity_2m?.[i];
    if (temp != null && humidity != null) {
      const feelsLike = Math.round(heatIndexC(temp, humidity));
      if (!heat || feelsLike > heat.feelsLike) heat = { feelsLike, at };
    }
  }

  if (hoursChecked === 0) return null;

  const warnings: WeatherWarning[] = [];
  if (stormAt !== null) {
    warnings.push({
      kind: "thunderstorm",
      level: "red",
      title: "Thunderstorm expected",
      advice: "Stay indoors and away from trees and open fields.",
      at: stormAt,
    });
  }
  if (rain) {
    warnings.push({
      kind: "rain",
      level: rain.level,
      title: RAIN_TITLES[rain.level],
      advice: "Watch for floods and landslides in low or steep areas.",
      at: rain.at,
    });
  }
  if (heat && heat.feelsLike >= 42) {
    const extreme = heat.feelsLike >= 52;
    warnings.push({
      kind: "heat",
      level: extreme ? "red" : "orange",
      title: extreme ? "Extreme heat" : "Dangerous heat",
      advice: `Feels like ${heat.feelsLike}°C. Drink water and avoid the midday sun.`,
      at: heat.at,
    });
  }

  return warnings.sort(
    (a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || a.at - b.at,
  );
}
