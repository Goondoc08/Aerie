import { describe, expect, it } from 'vitest';
import { SCORING } from './config';
import { bestOpenWindow, scoreWeek, trustLimits, weekFrom, windowsOver, type Forecast, type Hour } from './scoring';
import { SEED_SPOTS } from './spots';
import { bestBet, rankSpots } from './where';

const DATES = ['2026-11-17', '2026-11-18', '2026-11-19'];
const f: Forecast = {
  hours: DATES.flatMap((d, k) => [7, 8, 9, 10, 14, 15, 16, 17].map((h): Hour =>
    ({ time: `${d}T${String(h).padStart(2, '0')}:00`, temp: 60, wind: 6 + k * 2, gust: 8, windDir: 0, cloud: 0, rain: 0 }))),
  days: DATES.map((date) => ({ date, sunrise: `${date}T06:47`, sunset: `${date}T17:24` })),
};
const none = { mode: 'none' as const, anchor: '', weekdays: [] };
const at = (now: string) => scoreWeek(f, now.slice(0, 10), 9, none, undefined, { now });

describe('finished windows', () => {
  it('a morning ends at 11, an evening at sunset', () => {
    expect(windowsOver(DATES[0], `${DATES[0]}T17:24`, `${DATES[0]}T10:59`)).toEqual({ morning: false, evening: false });
    expect(windowsOver(DATES[0], `${DATES[0]}T17:24`, `${DATES[0]}T11:00`)).toEqual({ morning: true, evening: false });
    expect(windowsOver(DATES[0], `${DATES[0]}T17:24`, `${DATES[0]}T17:24`)).toEqual({ morning: true, evening: true });
    expect(windowsOver(DATES[1], `${DATES[1]}T17:24`, `${DATES[0]}T23:00`)).toEqual({ morning: false, evening: false });
  });
  it('are never the best window or the best bet', () => {
    expect(bestOpenWindow(at('2026-11-17T06:00'))).toMatchObject({ date: DATES[0], which: 'morning' });
    expect(bestOpenWindow(at('2026-11-17T12:00'))).toMatchObject({ date: DATES[0], which: 'evening' });
    expect(bestOpenWindow(at('2026-11-17T19:30'))).toMatchObject({ date: DATES[1], which: 'morning' });
    const day = at('2026-11-17T12:00')[0];
    const rows = rankSpots(SEED_SPOTS, day, f.days[0].sunset, {}, 45);
    expect(bestBet(rows, day.over)?.which).toBe('evening');
    expect(bestBet(rows, { morning: true, evening: true })).toBeNull();
  });
});

describe('the week on screen', () => {
  it('knows the time of day and how old its forecast is', () => {
    const wk = weekFrom(f, Date.parse('2026-11-14T18:00:00Z'), '2026-11-17T19:30', none, SCORING);
    expect(wk[0]).toMatchObject({ date: DATES[0], over: { morning: true, evening: true }, confidence: 'rough' }); // day 4
    expect(bestOpenWindow(wk)!.date).toBe(DATES[1]);
  });
});

describe('the best window is only picked from days worth trusting', () => {
  it('a perfect day 7 loses to an ordinary day 1, and a forecast that is all guesses has no best', () => {
    const d = (date: string, morning: number, confidence: string) => ({ date, shift: false, morning, evening: 50, confidence });
    const days = [d('2026-11-17', 70, 'sharp'), d('2026-11-22', 75, 'rough'), d('2026-11-23', 100, 'a guess')];
    expect(bestOpenWindow(days)).toMatchObject({ date: '2026-11-22', score: 75 });
    expect(bestOpenWindow(days.slice(2))).toBeNull();
  });
});

describe('confidence counts from the day the forecast was made', () => {
  it('a six-day-old forecast is not sharp for today', () => {
    const label = (fetchedDay: string) => scoreWeek(f, DATES[0], 9, none, undefined, { fetchedDay })[0].confidence;
    expect(label('2026-11-17')).toBe(label('2026-11-15'));
    expect(label('2026-11-11')).not.toBe(label('2026-11-17'));
  });
  it('the line under the week names the last day to trust, and none when the forecast is too old', () => {
    const limits = (fetchedDay: string) => trustLimits(scoreWeek(f, DATES[0], 9, none, undefined, { fetchedDay }));
    expect(limits('2026-11-17')).toEqual({ sharp: '2026-11-19', rough: null });
    expect(limits('2026-11-16')).toEqual({ sharp: '2026-11-18', rough: '2026-11-19' });
    expect(limits('2026-11-08')).toEqual({ sharp: null, rough: null });
  });
});
