import { describe, expect, it } from 'vitest';
import { eveningHours, reason, scoreWeek, scoreWindow, type DayScore, type Forecast, type Hour } from './scoring';
import { isClearMorning } from './fronts';
import { SEED_SPOTS } from './spots';
import { rankSpots } from './where';

const D = '2026-11-17';
const hour = (h: number, o: Partial<Record<keyof Hour, unknown>> = {}) =>
  ({ time: `${D}T${String(h).padStart(2, '0')}:00`, temp: 60, wind: 4, gust: 8, windDir: 0, cloud: 0, rain: 0, ...o }) as Hour;
const f = (hours: Hour[]): Forecast => ({ hours, days: [{ date: D, sunrise: `${D}T06:47`, sunset: `${D}T17:24` }] });
const scores = (hours: Hour[]) => { const [d] = scoreWeek(f(hours), D, 1); return [d.morning, d.evening]; };
const blank = { wind: null, gust: null, cloud: null, rain: null, temp: null };

describe('missing hours are never read as calm, clear weather', () => {
  it('a window with blanks has no score and says so', () => {
    const am = [hour(7), hour(8, blank), hour(9, blank), hour(10, blank)];
    expect(scoreWindow(am)).toBeNull();
    expect(reason(am, '7')).toBe('No forecast for this window yet.');
  });
  it('a forecast that stops at 11 AM has a morning but no evening', () => {
    expect(scores([7, 8, 9, 10, 11].map((h) => hour(h)))).toEqual([100, null]);
    expect(scores([7, 8, 15, 16, 17].map((h) => hour(h)))).toEqual([null, 100]);
  });
  it('evening hours are the three before sunset, whatever minute it falls on', () => {
    const all = f(Array.from({ length: 24 }, (_, h) => hour(h)));
    const at = (sunset: string) => eveningHours(all, D, `${D}T${sunset}`).map((h) => Number(h.time.slice(11, 13)));
    expect([at('17:24'), at('20:00'), at('20:01')]).toEqual([[15, 16, 17], [17, 18, 19], [18, 19, 20]]);
  });
  it('a blank morning after a front is not the first clear one', () => {
    expect(isClearMorning(f([7, 8, 9, 10].map((h) => hour(h))), D)).toBe(true);
    expect(isClearMorning(f([7, 8, 9, 10].map((h) => hour(h, blank))), D)).toBe(false);
    expect(isClearMorning(f([hour(7)]), D)).toBe(false);
  });
  it('a tidal spot without a score still shows its real low tide', () => {
    const day: DayScore = { date: D, shift: false, morning: null, evening: 70, confidence: 'sharp' };
    const spot = SEED_SPOTS.find((s) => s.tidal)!;
    const [r] = rankSpots([spot], day, `${D}T17:24`, { [spot.stationId!]: [{ time: `${D} 00:30`, ft: 1.2, type: 'H' }, { time: `${D} 08:00`, ft: 0.1, type: 'L' }, { time: `${D} 21:00`, ft: 1.2, type: 'H' }] }, 45);
    expect(r.morning).toMatchObject({ score: null, low: { ft: 0.1 } });
  });
  it('a spot with a gap in its own forecast falls back to the main one', () => {
    const day: DayScore = { date: D, shift: false, morning: 90, evening: 70, confidence: 'sharp' };
    const [r] = rankSpots(SEED_SPOTS.slice(0, 1), day, `${D}T17:24`, {}, 45, { base: () => ({ morning: null, evening: 40 }) });
    expect([r.morning.score, r.evening.score, r.ownForecast]).toEqual([90, 40, false]);
  });
});
