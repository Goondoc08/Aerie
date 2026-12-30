import { describe, expect, it, vi } from 'vitest';
import fixtures from '../../fixtures.json';
import { clock12 } from './dates';
import { scoreWeek, tideAdjustment, waterLevel, type Forecast, type Hour, type TidePoint } from './scoring';
import { SEED_SPOTS } from './spots';
import { covers, dayLow, feet, outdated, parseTides, refreshTides, tidesUrl } from './tides';
import { bestBet, rankSpots, type TideMap } from './where';

const tides: TidePoint[] = parseTides({
  predictions: fixtures.tides_station_8771450_MLLW_ft_local.map((p) => ({ t: p.t, v: String(p.ft), type: p.type })),
});
const map: TideMap = { '8771450': tides };
// The fixture holds Galveston Pier 21 tides only, so point both tidal spots at that station here.
const SPOTS = SEED_SPOTS.map((s) => (s.tidal ? { ...s, stationId: '8771450' } : s));

function fixtureForecast(): Forecast {
  const hours: Hour[] = [];
  const add = (date: string, hr: number, r: number[]) =>
    hours.push({ time: `${date}T${String(hr).padStart(2, '0')}:00`, temp: r[0], wind: r[1], gust: r[2], windDir: r[3], cloud: r[4], rain: r[5] });
  for (const d of fixtures.days) {
    d.morningHours_07_08_09_10.forEach((r, i) => add(d.date, 7 + i, r));
    d.eveningHours_15_16_17.forEach((r, i) => add(d.date, 15 + i, r));
  }
  return { hours, days: fixtures.days.map((d) => ({ date: d.date, sunrise: `${d.date}T${d.sunrise}`, sunset: `${d.date}T${d.sunset}` })) };
}
const f = fixtureForecast();
const week = scoreWeek(f, '2026-11-15', 9);
const rows = (date: string, maxDrive = 45, t: TideMap = map) => {
  const day = week.find((d) => d.date === date)!;
  return rankSpots(SPOTS, day, f.days.find((d) => d.date === date)!.sunset, t, maxDrive);
};
const spot = (date: string, name: string, maxDrive = 45) => rows(date, maxDrive).find((r) => r.spot.name === name)!;
const scores = (date: string, name: string) => {
  const r = spot(date, name);
  return [r.morning.score, r.evening.score];
};

describe('tide predictions', () => {
  it('reads NOAA text heights as numbers', () => {
    expect(tides[1]).toEqual({ time: '2026-11-15 13:48', ft: 0.258, type: 'L' });
    expect(parseTides({ predictions: [{ t: '2026-11-15 13:48', v: '-0.2', type: 'LL' }] })[0].type).toBe('L');
  });
  it('asks NOAA for the agreed product and units', () => {
    const u = new URL(tidesUrl('8771450', '2026-11-15'));
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      product: 'predictions', interval: 'hilo', datum: 'MLLW', units: 'english', time_zone: 'lst_ldt',
      station: '8771450', begin_date: '20261114', end_date: '20261124',
    });
  });
  it('card line shows the lowest low of the day', () => {
    const l = dayLow(tides, '2026-11-19')!;
    expect(`${clock12(l.time)} · ${feet(l.ft)} ft`).toBe('7:10 AM · 0.9 ft');
    expect(feet(dayLow(tides, '2026-11-22')!.ft)).toBe('0.0');
  });
});

describe('tidal spots, Galveston Pier 21 tides', () => {
  it('inland spots keep the window score', () => {
    for (const d of week) expect(scores(d.date, 'Brazos Bend State Park')).toEqual([d.morning, d.evening]);
  });
  it('water between tides is followed, not just the lows', () => {
    expect(scores('2026-11-17', 'Texas City Dike')).toEqual([84 - 8, 94]); // falling, about 0.9 ft in the morning; low at 3:26 PM, 0.5 ft
    const at = (date: string, which: 'morning' | 'evening') => waterLevel(tides, date, which, f.days.find((d) => d.date === date)!.sunset)!;
    expect(at('2026-11-17', 'morning')).toBeCloseTo(0.94, 1); // worked by hand from 1.54 ft at 11:59 PM to 0.51 ft at 3:26 PM
    expect(at('2026-11-17', 'evening')).toBeCloseTo(0.51, 1);
  });
  it('a low just outside the old window still counts when the water is low', () => {
    // Texas City, Jan 2 2026: low at 11:02 AM, -0.89 ft. The old rule took 15 off because it came after 11.
    const jan: TidePoint[] = [{ time: '2026-01-01 19:30', ft: 1, type: 'H' }, { time: '2026-01-02 11:02', ft: -0.89, type: 'L' }, { time: '2026-01-02 20:00', ft: 0.9, type: 'H' }];
    expect(tideAdjustment(waterLevel(jan, '2026-01-02', 'morning', '2026-01-02T17:33')!)).toBe(8);
  });
  it('is unknown, not guessed, when predictions do not surround the window', () => {
    const late: TidePoint[] = [{ time: '2026-11-17 09:00', ft: 0, type: 'L' }, { time: '2026-11-17 20:00', ft: 1, type: 'H' }];
    expect(waterLevel(late, '2026-11-17', 'morning', '2026-11-17T17:24')).toBeNull();
    expect(waterLevel(late, '2026-11-17', 'evening', '2026-11-17T17:24')).not.toBeNull();
  });
  it('water at 0.3 ft or less adds 8', () => {
    expect(scores('2026-11-15', 'Texas City Dike')).toEqual([0, 0]); // low 0.26 ft at 1:48 PM, but about 0.4 ft by the scored hours
    expect(scores('2026-11-22', 'Texas City Dike')[0]).toBe(67 + 8); // -0.02 ft at 7:53 AM
  });
  it('water from 0.7 to 1.1 ft takes 8 off', () => {
    expect(scores('2026-11-19', 'Texas City Dike')).toEqual([73 - 8, 67 - 8]); // about 0.9 ft both times
  });
  it('water from 0.3 to 0.7 ft changes nothing', () => {
    expect(scores('2026-11-20', 'Texas City Dike')[0]).toBe(85); // 0.59 ft at 7:12 AM
  });
  it('without tide data the score is left alone and flagged', () => {
    const r = rows('2026-11-17', 45, {}).find((x) => x.spot.name === 'San Luis Pass')!;
    expect(r.tideMissing).toBe(true);
    expect([r.morning.score, r.evening.score]).toEqual([84, 94]);
  });
});

describe('spot list and best bet', () => {
  it('is nearest first and keeps every spot whatever the max drive', () => {
    const list = rows('2026-11-17', 20);
    expect(list).toHaveLength(8);
    expect(list.map((r) => r.spot.driveMin)).toEqual([10, 15, 15, 40, 40, 50, 60, 65]);
    expect(list.filter((r) => !r.inRange).map((r) => r.spot.name)).toEqual([
      'Brazos Bend State Park', 'Texas City Dike', 'Brazoria NWR', 'San Luis Pass', 'Quintana Neotropical Bird Sanctuary',
    ]);
  });
  it('best bet: highest score in range, then shortest drive', () => {
    const b = bestBet(rows('2026-11-17'))!;
    expect([b.row.spot.name, b.which, b.score]).toEqual(['Delores Fenwick Nature Center', 'evening', 94]);
    const t = bestBet(rows('2026-11-22'))!;
    expect([t.row.spot.name, t.which, t.score]).toEqual(['Texas City Dike', 'morning', 75]);
  });
  it('a tidal spot whose tide failed to load does not win the best bet by default', () => {
    // Nov 17 evening: every spot is 94 before tides, and without tide data the dike would skip its tide points.
    const day = { ...week.find((d) => d.date === '2026-11-17')!, morning: 80, evening: 80 };
    const base = (s: { name: string }) => (s.name === 'Texas City Dike' ? { morning: 92, evening: 92 } : null);
    expect(bestBet(rankSpots(SPOTS, day, '2026-11-17T17:24', {}, 45, { base }))!.row.spot.tidal).toBe(false);
    const only = SPOTS.filter((s) => s.name === 'Texas City Dike');
    expect(bestBet(rankSpots(only, day, '2026-11-17T17:24', {}, 45, { base }))!.score).toBe(92);
  });
  it('days past the end of saved tides are unknown, not "no low tide"', () => {
    expect([covers(tides, '2026-11-17'), covers(tides, '2026-12-25'), covers(undefined, '2026-11-17')]).toEqual([true, false, false]);
  });
  it('best bet ignores spots beyond the max drive', () => {
    const t = bestBet(rows('2026-11-22', 35))!;
    expect(t.row.spot.name).toBe('Delores Fenwick Nature Center');
    expect(bestBet(rows('2026-11-22', 5))).toBeNull();
  });
});

describe('hourly water levels', () => {
  // San Luis Pass, Apr 18 2026, from NOAA. A curve between that day's tides gave 0.25 ft and +8 for the evening.
  const hour = (h: number, v: string) => ({ t: `2026-04-18 ${String(h).padStart(2, '0')}:00`, v });
  const hourly = [hour(16, '1.182'), hour(17, '1.087'), hour(18, '0.905'), hour(19, '0.653'), hour(20, '0.37')];
  const hilo = [{ t: '2026-04-18 14:45', v: '1.21', type: 'H' }, { t: '2026-04-18 22:50', v: '-0.14', type: 'L' }];
  it('beat the curve, and use exactly the three hour marks before sunset', () => {
    const pts = parseTides({ predictions: hilo, hourly });
    expect(waterLevel(pts, '2026-04-18', 'evening', '2026-04-18T19:51')).toBeCloseTo((1.087 + 0.905 + 0.653) / 3, 5);
    expect(waterLevel(pts, '2026-04-18', 'evening', '2026-04-18T20:01')).toBeCloseTo((0.905 + 0.653 + 0.37) / 3, 5);
    expect(dayLow(pts, '2026-04-18')?.ft).toBe(-0.14); // hourly levels are never shown as a low tide
  });
  it('a hole in the predictions is unknown, not bridged', () => {
    const pts = parseTides({ predictions: [{ t: '2026-04-16 09:00', v: '0', type: 'L' }, { t: '2026-04-20 09:00', v: '0', type: 'L' }] });
    expect(waterLevel(pts, '2026-04-18', 'evening', '2026-04-18T19:51')).toBeNull();
  });
  it('are fetched with the highs and lows; a station without them still loads, a lost connection does not', async () => {
    let answer: () => Response = () => Response.json({ predictions: hourly });
    vi.stubGlobal('fetch', async (u: string) => (u.includes('interval=hilo') ? Response.json({ predictions: hilo }) : answer()));
    const full = await refreshTides('8771972');
    expect(outdated(full.data)).toBe(false);
    expect(parseTides(full.data).filter((p) => p.type === 'hour')).toHaveLength(5);
    answer = () => Response.json({ error: { message: 'No Predictions data was found.' } });
    const small = await refreshTides('8772132');
    expect(outdated(small.data)).toBe(false); // so it is not fetched again on every open
    expect(parseTides(small.data)).toHaveLength(2);
    answer = () => new Response('', { status: 503 });
    await expect(refreshTides('8771972')).rejects.toThrow('503');
    vi.unstubAllGlobals();
    expect(outdated({ predictions: hilo })).toBe(true); // saved by the version before
  });
});
