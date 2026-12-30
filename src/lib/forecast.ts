import { FRONT, TIMEZONE } from './config';
import type { CacheRow } from './db';
import { ask } from './net';
import { parseForecast } from './scoring';

const FIELDS = ['temperature_2m', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m', 'cloud_cover', 'precipitation_probability'];

/** A front up to lookAheadDays back can still mark today, and spotting it needs the afternoon before it too. */
export const PAST_DAYS = FRONT.lookAheadDays + 1;

/** One location, or several comma-separated (Open-Meteo then answers with a list, in the same order). */
export function forecastUrl(lat: number | string, lng: number | string): string {
  const q = new URLSearchParams({
    latitude: String(lat), longitude: String(lng),
    hourly: FIELDS.join(','), daily: 'sunrise,sunset',
    temperature_unit: 'fahrenheit', wind_speed_unit: 'mph',
    timezone: TIMEZONE, timeformat: 'unixtime', forecast_days: '10',
    past_days: String(PAST_DAYS),
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** Throws unless a reply is complete enough to read; a bad one must never reach the cache. */
export function checkForecast(raw: any): void {
  const n = raw?.hourly?.time?.length;
  if (!Array.isArray(raw?.hourly?.time) || !n) throw new Error('Forecast is missing its hours');
  for (const f of FIELDS) if (!Array.isArray(raw.hourly[f]) || raw.hourly[f].length !== n) throw new Error(`Forecast is missing ${f}`);
  const { sunrise, sunset } = raw.daily ?? {};
  if (!Array.isArray(sunrise) || !sunrise.length || !Array.isArray(sunset) || sunset.length !== sunrise.length) throw new Error('Forecast is missing sunrise or sunset');
  if ([...raw.hourly.time, ...sunrise, ...sunset].some((t) => t == null)) throw new Error('Forecast has blank times');
  parseForecast(raw);
}

/** Fetch the forecast. Throws if anything is off; the caller keeps the old copy. */
export async function refreshForecast(lat: number, lng: number): Promise<CacheRow> {
  const res = await ask(forecastUrl(lat, lng), {}, 'Open-Meteo');
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  const data = await res.json();
  checkForecast(data);
  return { source: 'forecast', fetchedAt: Date.now(), data, lat, lng };
}

export interface Point { lat: number; lng: number }
/** Spots closer than about 1 km share a forecast; Open-Meteo's grid is coarser than that anyway. */
export const pointKey = (p: Point) => `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`;
export const SPOT_FORECASTS = 'forecast:spots';

/** Every spot's forecast in one request. Stored raw as { keys, results } in request order. */
export async function refreshSpotForecasts(points: Point[]): Promise<CacheRow> {
  const unique = [...new Map(points.map((p) => [pointKey(p), p])).entries()];
  if (unique.length === 0) throw new Error('No spots to forecast');
  const res = await ask(forecastUrl(unique.map(([, p]) => p.lat.toFixed(4)).join(','), unique.map(([, p]) => p.lng.toFixed(4)).join(',')), {}, 'Open-Meteo');
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  const body = await res.json();
  const results = Array.isArray(body) ? body : [body];
  if (results.length !== unique.length) throw new Error('Open-Meteo returned the wrong number of spot forecasts');
  results.forEach(checkForecast);
  return { source: SPOT_FORECASTS, fetchedAt: Date.now(), data: { keys: unique.map(([k]) => k), results } };
}
