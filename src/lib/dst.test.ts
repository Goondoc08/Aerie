import { describe, expect, it } from 'vitest';
import { eveningHours, morningHours, parseForecast } from './scoring';

/** A reply the way Open-Meteo sends it: unix seconds, hours counted from local midnight on the day asked. */
function reply(firstMidnightUtc: string, days: number, sun: [string, string][]) {
  const t0 = Date.parse(firstMidnightUtc) / 1000;
  const time = Array.from({ length: days * 24 }, (_, i) => t0 + i * 3600);
  const fill = (v: number) => time.map(() => v);
  return {
    hourly: {
      time, temperature_2m: time.map((_, i) => i), wind_speed_10m: fill(4), wind_gusts_10m: fill(8),
      wind_direction_10m: fill(0), cloud_cover: fill(0), precipitation_probability: fill(0),
    },
    daily: {
      time: Array.from({ length: days }, (_, i) => t0 + i * 86400),
      sunrise: sun.map(([r]) => Date.parse(r) / 1000), sunset: sun.map(([, s]) => Date.parse(s) / 1000),
    },
  };
}

describe('daylight saving changes', () => {
  it('spring: hours, sunrise and sunset move with the clock on Mar 14 2027', () => {
    const f = parseForecast(reply('2027-03-13T06:00:00Z', 3, [
      ['2027-03-13T12:33:00Z', '2027-03-14T00:27:00Z'], ['2027-03-14T12:32:00Z', '2027-03-15T00:27:00Z'], ['2027-03-15T12:31:00Z', '2027-03-16T00:28:00Z'],
    ]));
    expect(f.days.map((d) => [d.date, d.sunrise.slice(11), d.sunset.slice(11)])).toEqual([
      ['2027-03-13', '06:33', '18:27'], ['2027-03-14', '07:32', '19:27'], ['2027-03-15', '07:31', '19:28'],
    ]);
    // 7 AM CST is hour 7 of the reply; the next day 7 AM CDT is only 23 hours later.
    expect(morningHours(f, '2027-03-13')[0].temp).toBe(7);
    expect(morningHours(f, '2027-03-14')[0].temp).toBe(30);
    expect(eveningHours(f, '2027-03-15', f.days[2].sunset).map((h) => h.time.slice(11))).toEqual(['17:00', '18:00', '19:00']);
  });
  it('fall: the day after the change scores 7 to 10 AM, not 6 to 9', () => {
    const f = parseForecast(reply('2026-10-31T05:00:00Z', 3, [
      ['2026-10-31T12:33:00Z', '2026-10-31T23:35:00Z'], ['2026-11-01T12:34:00Z', '2026-11-01T23:34:00Z'], ['2026-11-02T12:35:00Z', '2026-11-02T23:34:00Z'],
    ]));
    expect(f.days.map((d) => [d.date, d.sunrise.slice(11)])).toEqual([['2026-10-31', '07:33'], ['2026-11-01', '06:34'], ['2026-11-02', '06:35']]);
    expect(morningHours(f, '2026-11-01').map((h) => h.temp)).toEqual([32, 33, 34, 35]); // 25-hour day
  });
  it('copies cached before this change still read', () => {
    const raw = reply('2026-12-01T06:00:00Z', 1, [['2026-12-01T13:00:00Z', '2026-12-01T23:22:00Z']]) as any;
    raw.hourly.time = raw.hourly.time.map((_: number, i: number) => `2026-12-01T${String(i).padStart(2, '0')}:00`);
    raw.daily = { time: ['2026-12-01'], sunrise: ['2026-12-01T07:00'], sunset: ['2026-12-01T17:22'] };
    const f = parseForecast(raw);
    expect([f.days[0].date, morningHours(f, '2026-12-01')[0].temp]).toEqual(['2026-12-01', 7]);
  });
});
