import { DAYS_SHOWN, TIMEZONE } from './config';
import { addDays, compactDay, dayOf, todayIn } from './dates';
import type { CacheRow } from './db';
import { ask } from './net';
import type { TidePoint } from './scoring';

export const tideKey = (station: string) => `tides:${station}`;

export function tidesUrl(station: string, fromDay: string, interval: 'hilo' | 'h' = 'hilo'): string {
  const q = new URLSearchParams({
    product: 'predictions', application: 'aerie', station,
    begin_date: compactDay(addDays(fromDay, -1)), // the day before, so this morning's water level has a tide on each side
    end_date: compactDay(addDays(fromDay, DAYS_SHOWN)),
    datum: 'MLLW', units: 'english', time_zone: 'lst_ldt', interval, format: 'json',
  });
  return `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?${q}`;
}

/** NOAA gives heights as text and may write lower lows as "LL"; normalise to numbers and H/L, then the hourly levels. */
export function parseTides(raw: any): TidePoint[] {
  const point = (p: any, type: TidePoint['type']) => ({ time: p.t, ft: Number(p.v), type });
  return [
    ...(raw?.predictions ?? []).map((p: any) => point(p, String(p.type).startsWith('L') ? 'L' : 'H')),
    ...(raw?.hourly ?? []).map((p: any) => point(p, 'hour')),
  ];
}

/** Copies saved before hourly levels were fetched have none; they are fetched again. */
export const outdated = (raw: any): boolean => !Array.isArray(raw?.hourly);

async function askTides(station: string, interval: 'hilo' | 'h') {
  const res = await ask(tidesUrl(station, todayIn(TIMEZONE), interval), {}, 'NOAA');
  if (!res.ok) throw new Error(`NOAA answered ${res.status}`);
  return res.json();
}

/** Fetch one station's highs, lows and hourly levels. Throws if anything is off; the caller keeps the old copy. */
export async function refreshTides(station: string): Promise<CacheRow> {
  const [hilo, hourly] = await Promise.all([askTides(station, 'hilo'), askTides(station, 'h')]);
  if (hilo?.error) throw new Error(`NOAA: ${hilo.error.message ?? 'error'}`);
  if (!hilo?.predictions?.length) throw new Error('Tide predictions are missing or malformed');
  // Smaller stations answer the hourly request with an error; their highs and lows still work.
  const data = { ...hilo, hourly: hourly?.predictions ?? [] };
  const pts = parseTides(data);
  if (pts.length === 0 || pts.some((p) => !p.time || !Number.isFinite(p.ft))) throw new Error('Tide predictions are missing or malformed');
  return { source: tideKey(station), fetchedAt: Date.now(), data };
}

/** Whether the predictions reach this day; "no low tide" is only true when they do. */
export const covers = (tides: TidePoint[] | undefined, date: string): tides is TidePoint[] => !!tides?.some((t) => t.type !== 'hour' && dayOf(t.time) === date);

/** The lowest low tide of the day, for the line on each card. */
export function dayLow(tides: TidePoint[], date: string): TidePoint | null {
  return tides.filter((t) => t.type === 'L' && dayOf(t.time) === date).sort((a, b) => a.ft - b.ft)[0] ?? null;
}

/** "0.258" -> "0.3", "-0.017" -> "0.0" */
export const feet = (ft: number) => (Math.round(ft * 10) / 10 || 0).toFixed(1);
