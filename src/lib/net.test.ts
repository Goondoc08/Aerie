import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkForecast, refreshForecast } from './forecast';
import { ask, latestOnly } from './net';

afterEach(() => vi.unstubAllGlobals());

const good = () => {
  const time = [1, 2, 3].map((h) => 1796000000 + h * 3600);
  const fill = time.map(() => 1);
  return {
    hourly: { time, temperature_2m: fill, wind_speed_10m: fill, wind_gusts_10m: fill, wind_direction_10m: fill, cloud_cover: fill, precipitation_probability: fill },
    daily: { sunrise: [1796000000], sunset: [1796030000] },
  } as any;
};

describe('forecast replies', () => {
  it('accepts a whole reply and refuses a partial one, so it never reaches the cache', async () => {
    expect(() => checkForecast(good())).not.toThrow();
    for (const spoil of [
      (r: any) => { delete r.hourly.time; }, (r: any) => { delete r.daily.sunrise; }, (r: any) => { delete r.daily; },
      (r: any) => { r.hourly.cloud_cover = [1]; }, (r: any) => { r.daily.sunset = [null]; },
    ]) {
      const r = good();
      spoil(r);
      expect(() => checkForecast(r)).toThrow();
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify(r)));
      await expect(refreshForecast(29.5, -95.2)).rejects.toThrow();
    }
  });
});

describe('overlapping refreshes', () => {
  it('only the newest request for a source counts; other sources are untouched', () => {
    const claim = latestOnly();
    const slow = claim('forecast'), birds = claim('birds'), fast = claim('forecast');
    expect([slow(), fast(), birds()]).toEqual([false, true, true]);
  });
});

describe('ask', () => {
  it('gives up on a source that never answers', async () => {
    vi.stubGlobal('fetch', async () => { throw new DOMException('timed out', 'TimeoutError'); });
    await expect(ask('https://x.test', {}, 'NOAA')).rejects.toThrow('NOAA took too long to answer');
  });
  it('passes a time limit to fetch and names the source when offline', async () => {
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { signal = init.signal; throw new TypeError('Failed to fetch'); });
    await expect(ask('https://x.test', {}, 'eBird')).rejects.toThrow('Could not reach eBird');
    expect(signal).toBeInstanceOf(AbortSignal);
  });
});
