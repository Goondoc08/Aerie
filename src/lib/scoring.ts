import { CONFIDENCE, DAYS_SHOWN, SCORING, TIDE, TIMEZONE, VERDICTS, WINDOWS, type VerdictWord, type Weights } from './config';
import { dayOf, daysBetween, hourOf, localStamp, minutesOf } from './dates';
import { isWorkDay, type Schedule } from './shifts';

export interface Hour {
  time: string; // "2026-11-17T07:00"
  temp: number;
  wind: number;
  gust: number;
  windDir: number;
  cloud: number;
  rain: number;
}

export interface Forecast {
  hours: Hour[];
  days: { date: string; sunrise: string; sunset: string }[];
}

const stamp = localStamp(TIMEZONE);
/**
 * Open-Meteo writes local times with one fixed offset for the whole reply, which is an hour out past a
 * daylight saving change, so the app asks for unix seconds. Text times are from copies cached before that.
 */
const local = (t: number | string) => (typeof t === 'number' ? stamp(new Date(t * 1000)) : t);

/** Turn the raw Open-Meteo response into rows. */
export function parseForecast(raw: any): Forecast {
  const h = raw.hourly;
  const hours: Hour[] = h.time.map((time: number | string, i: number) => ({
    time: local(time),
    temp: h.temperature_2m[i],
    wind: h.wind_speed_10m[i],
    gust: h.wind_gusts_10m[i],
    windDir: h.wind_direction_10m[i],
    cloud: h.cloud_cover[i],
    rain: h.precipitation_probability[i],
  }));
  const days = raw.daily.sunrise.map((rise: number | string, i: number) => {
    const sunrise = local(rise);
    return { date: dayOf(sunrise), sunrise, sunset: local(raw.daily.sunset[i]) };
  });
  return { hours, days };
}

export function morningHours(f: Forecast, date: string): Hour[] {
  return f.hours.filter((h) => dayOf(h.time) === date && WINDOWS.morningHours.includes(hourOf(h.time)));
}

/** The N hourly marks in the N hours before sunset. */
export function eveningHours(f: Forecast, date: string, sunset: string): Hour[] {
  const cutoff = minutesOf(sunset), from = cutoff - WINDOWS.eveningHourCount * 60;
  return f.hours.filter((h) => dayOf(h.time) === date && minutesOf(h.time) >= from && minutesOf(h.time) < cutoff);
}

/** True when every value the score needs is there. */
export const whole = (h: Hour) => [h.wind, h.gust, h.cloud, h.rain].every((v) => v != null);

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The one scoring rule, used for both windows. Returns null when any of it is missing: a gap must not pass for calm weather. */
export function scoreWindow(hours: Hour[], S: Weights = SCORING): number | null {
  const ok = hours;
  if (ok.length === 0 || !ok.every(whole)) return null;
  const wind = avg(ok.map((h) => h.wind));
  const gust = Math.max(...ok.map((h) => h.gust));
  const rain = Math.max(...ok.map((h) => h.rain));
  const cloud = avg(ok.map((h) => h.cloud));
  let score = S.start;
  score -= Math.max(0, wind - S.windFreeMph) * S.windPerMph;
  score -= Math.max(0, gust - S.gustFreeMph) * S.gustPerMph;
  score -= rain * S.rainPerPercent;
  if (cloud > S.cloudHeavyAbove) score -= S.cloudHeavyPenalty;
  else if (cloud >= S.cloudPartFrom) score -= S.cloudPartPenalty;
  return clamp(score);
}

export const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));

export function verdict(score: number): VerdictWord {
  return VERDICTS.find((v) => score >= v.min)!.word;
}

export interface TidePoint {
  time: string; // "2026-11-17 14:37" or with a T
  ft: number;
  /** High, low, or the level on the hour. */
  type: 'H' | 'L' | 'hour';
}

export function lowTideInWindow(
  tides: TidePoint[], date: string, which: 'morning' | 'evening', sunset: string,
): TidePoint | null {
  const from = (which === 'morning' ? TIDE.morningFromHour : TIDE.eveningFromHour) * 60;
  const to = which === 'morning' ? TIDE.morningToHour * 60 : minutesOf(sunset);
  const lows = tides.filter((t) => {
    const m = minutesOf(t.time);
    return t.type === 'L' && dayOf(t.time) === date && m >= from && m <= to;
  });
  return lows.sort((a, b) => a.ft - b.ft)[0] ?? null;
}

/** Neighbouring tides are never further apart than this. */
const MAX_TIDE_GAP_MIN = 30 * 60;
/** A local time as a minute count; tide and window times are both local, so they compare directly. */
const minuteOf = (t: string) => daysBetween('2020-01-01', dayOf(t)) * 1440 + minutesOf(t);

/**
 * Average predicted water level over a window's scored hours, in feet above MLLW: NOAA's own hourly level, or
 * for the smaller stations that only have highs and lows, a curve between them (Gulf tides stray from it by
 * up to 0.7 ft). Null when the predictions do not reach the window.
 */
export function waterLevel(tides: TidePoint[], date: string, which: 'morning' | 'evening', sunset: string): number | null {
  const last = Math.ceil(minutesOf(sunset) / 60) - 1;
  const hours = which === 'morning' ? WINDOWS.morningHours : Array.from({ length: WINDOWS.eveningHourCount }, (_, i) => last - i);
  const hourly = new Map(tides.filter((t) => t.type === 'hour').map((t) => [minuteOf(t.time), t.ft]));
  const pts = tides.filter((t) => t.type !== 'hour').map((t) => ({ m: minuteOf(t.time), ft: t.ft })).sort((a, b) => a.m - b.m);
  const levels: number[] = [];
  for (const h of hours) {
    const m = minuteOf(`${date}T00:00`) + h * 60;
    const known = hourly.get(m);
    if (known != null) { levels.push(known); continue; }
    const i = pts.findIndex((p) => p.m >= m);
    if (i < 0 || (i === 0 && pts[0].m > m)) return null;
    const b = pts[i], a = pts[i - 1] ?? b;
    if (b.m - a.m > MAX_TIDE_GAP_MIN) return null; // predictions missing in between
    levels.push(a === b ? b.ft : a.ft + ((b.ft - a.ft) * (1 - Math.cos((Math.PI * (m - a.m)) / (b.m - a.m)))) / 2);
  }
  return avg(levels);
}

/** Points a tidal spot adds to (or takes from) a window's score, by the water level during it. */
export function tideAdjustment(ft: number): number {
  if (ft <= TIDE.goodAtOrBelowFt) return TIDE.goodBonus;
  if (ft > TIDE.highAboveFt) return -TIDE.highPenalty;
  if (ft > TIDE.poorAboveFt) return -TIDE.poorPenalty;
  return 0;
}

export function confidence(dayNumber: number): string {
  return CONFIDENCE.find((c) => dayNumber <= c.throughDay)!.label;
}

/** "sharp, good to plan on" */
export const confidenceText = (label: string) => `${label}, ${CONFIDENCE.find((c) => c.label === label)?.means ?? ''}`;

/** The last day shown that is sharp, and the last that is rough, for the line under the week; null when there is none. */
export function trustLimits(days: DayScore[]): { sharp: string | null; rough: string | null } {
  const last = (label: string) => days.filter((d) => d.confidence === label).at(-1)?.date ?? null;
  return { sharp: last(CONFIDENCE[0].label), rough: last(CONFIDENCE[1].label) };
}

export interface DayScore {
  date: string;
  shift: boolean;
  morning: number | null;
  evening: number | null;
  confidence: string;
  /** Windows already finished today; they are never recommended. */
  over?: Over;
}
export interface Over { morning: boolean; evening: boolean }

/** Which of a day's windows are finished at `now` ("2026-11-17T19:30"): mornings after the last scored hour, evenings at sunset. */
export function windowsOver(date: string, sunset: string, now: string): Over {
  if (dayOf(now) !== date) return { morning: dayOf(now) > date, evening: dayOf(now) > date };
  const m = minutesOf(now);
  return { morning: m >= (Math.max(...WINDOWS.morningHours) + 1) * 60, evening: m >= minutesOf(sunset) };
}

/**
 * Up to `count` days starting at `today`; older cached days are dropped. `now` marks finished windows.
 * Confidence counts from `fetchedDay`, the day the forecast was made: an old copy does not get surer with age.
 */
export function scoreWeek(
  f: Forecast, today: string, count: number, schedule?: Schedule | string, w: Weights = SCORING,
  at: { now?: string; fetchedDay?: string } = {},
): DayScore[] {
  return f.days
    .filter((d) => d.date >= today)
    .slice(0, count)
    .map((d) => ({
      date: d.date,
      shift: isWorkDay(d.date, schedule),
      ...scoreDay(f, d.date, d.sunset, w),
      confidence: confidence(daysBetween(at.fetchedDay ?? today, d.date) + 1),
      over: at.now ? windowsOver(d.date, d.sunset, at.now) : undefined,
    }));
}

/** Both windows' scores; a window with hours missing has none. */
function scoreDay(f: Forecast, date: string, sunset: string, w: Weights) {
  const am = morningHours(f, date), pm = eveningHours(f, date, sunset);
  return {
    morning: am.length < WINDOWS.morningHours.length ? null : scoreWindow(am, w),
    evening: pm.length < WINDOWS.eveningHourCount ? null : scoreWindow(pm, w),
  };
}

/** The week on screen: today onwards at `now`, with finished windows marked and trust counted from when it was fetched. */
export const weekFrom = (f: Forecast, fetchedAt: number, now: string, schedule: Schedule, w: Weights): DayScore[] =>
  scoreWeek(f, dayOf(now), DAYS_SHOWN, schedule, w, { now, fetchedDay: dayOf(stamp(new Date(fetchedAt))) });

/** Window scores for one day from a forecast (used for a spot's own forecast). */
export function dayWindows(f: Forecast, date: string, w: Weights = SCORING): { morning: number | null; evening: number | null } | null {
  const d = f.days.find((x) => x.date === date);
  if (!d) return null;
  return scoreDay(f, date, d.sunset, w);
}

/** Days too far ahead for their score to mean anything; the best window is never picked from them. */
const isGuess = (d: DayScore) => d.confidence === CONFIDENCE.at(-1)!.label;

/** Highest-scoring window on a non-shift day that is not over yet and not a guess; ties go to the earlier one. */
export function bestOpenWindow(days: DayScore[]): { date: string; which: 'morning' | 'evening'; score: number } | null {
  let best: { date: string; which: 'morning' | 'evening'; score: number } | null = null;
  for (const d of days) {
    if (d.shift || isGuess(d)) continue;
    for (const which of ['morning', 'evening'] as const) {
      if (d.over?.[which]) continue;
      const score = d[which];
      if (score != null && (!best || score > best.score)) best = { date: d.date, which, score };
    }
  }
  return best;
}

const avgOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];

/** The one-line reason, e.g. "Light wind, clear, 50°F at 7." */
export function reason(hours: Hour[], at: string, w: Weights = SCORING): string {
  if (hours.length === 0 || !hours.every(whole) || hours[0].temp == null) return 'No forecast for this window yet.';
  const wind = avgOf(hours.map((h) => h.wind));
  const gust = Math.max(...hours.map((h) => h.gust));
  const cloud = avgOf(hours.map((h) => h.cloud));
  const rain = Math.max(...hours.map((h) => h.rain));
  const parts = [wind <= 9 ? 'light wind' : wind <= 12 ? 'moderate wind' : 'windy'];
  if (gust > 25) parts.push(`gusts to ${Math.round(gust)}`);
  parts.push(cloud > w.cloudHeavyAbove ? 'overcast' : cloud >= w.cloudPartFrom ? 'mixed cloud' : 'clear');
  if (rain >= 15) parts.push(`${rain}% rain chance`);
  const text = parts.join(', ');
  return `${text[0].toUpperCase()}${text.slice(1)}, ${Math.round(hours[0].temp)}°F at ${at}.`;
}
