import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { REFRESH_HOURS, TIDE, TIMEZONE } from './lib/config';
import { db, type CacheRow } from './lib/db';
import { HOTSPOTS, HOTSPOTS_VISIT, rankHotspots, refreshHotspots } from './lib/hotspots';
import { analyseBirds, refreshBirds, type BirdGroup, type Report } from './lib/birds';
import { dayId, dayOf, nowIn, todayIn, addDays } from './lib/dates';
import { pointKey, refreshForecast, refreshSpotForecasts, SPOT_FORECASTS } from './lib/forecast';
import { frontTags } from './lib/fronts';
import { latestOnly } from './lib/net';
import { near, notesFor } from './lib/notes';
import { bestOpenWindow, parseForecast, weekFrom, type Forecast } from './lib/scoring';
import { loadSettings, placeOf, saveSettings, scheduleOf, weightsOf, type Place, type Settings } from './lib/settings';
import type { Spot } from './lib/spots';
import { covers, parseTides, refreshTides, tideKey } from './lib/tides';
import type { TideMap } from './lib/where';
import { Detail } from './ui/Detail';
import { Home } from './ui/Home';
import { SettingsScreen } from './ui/SettingsScreen';
import { Splash } from './ui/Splash';

const HOUR = 3600000;
/** The forecast for a place, remembering its name so an old copy can say whose it is. */
const loadForecast = async (at: { name: string; lat: number; lng: number }): Promise<CacheRow> =>
  ({ ...await refreshForecast(at.lat, at.lng), place: at.name });
/** Visit hotspots shown in Where to go. */
const VISIT_HOTSPOTS = 5;
const useHash = () => {
  const [hash, setHash] = useState(location.hash.slice(1));
  useEffect(() => {
    // Mark each history entry: only those opened from inside the app have an app page behind them.
    if (history.state == null) history.replaceState({ inApp: false }, '');
    const on = () => {
      if (history.state == null) history.replaceState({ inApp: true }, '');
      setHash(location.hash.slice(1));
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
};

/** Every station the app needs: the card's station plus each tidal spot's. */
const stationsFor = (spots: Spot[]) =>
  [...new Set([TIDE.homeStation, ...spots.filter((s) => s.tidal && s.stationId).map((s) => s.stationId!)])];

export interface Status { busy: boolean; failed: boolean; error?: string }
export type Sources = Record<string, Status>;

export default function App() {
  const hash = useHash();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [rows, setRows] = useState<Record<string, CacheRow>>({});
  const [status, setStatus] = useState<Sources>({});
  const [loaded, setLoaded] = useState(false);
  const [clock, setClock] = useState(() => Date.now()); // the time everything on screen is worked out for
  const [focus, setFocus] = useState<string | null>(null); // the card to return to
  const [noStorage, setNoStorage] = useState(false);
  const fromHome = useRef(false);

  const mark = (key: string, s: Partial<Status>) =>
    setStatus((prev) => ({ ...prev, [key]: { ...(prev[key] ?? { busy: false, failed: false }), ...s } }));

  // Each source is fetched on its own; a failure keeps that source's cached copy and marks only it.
  const claim = useRef(latestOnly());
  /** What each source is being fetched for right now, so an automatic refresh does not start a second copy. */
  const flying = useRef(new Map<string, string>());
  const run = useCallback(async (key: string, job: () => Promise<CacheRow>, what = '') => {
    const newest = claim.current(key);
    flying.current.set(key, what);
    // An old failure says nothing about this try; it must not read as "could not be loaded" while loading.
    mark(key, { busy: true, failed: false, error: undefined });
    try {
      const row = await job();
      if (!newest()) return;
      await db.cache.put(row);
      if (!newest()) return;
      setRows((prev) => ({ ...prev, [key]: row }));
      mark(key, { busy: false, failed: false, error: undefined });
    } catch (e) {
      if (!newest()) return;
      mark(key, { busy: false, failed: true, error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (newest()) flying.current.delete(key);
    }
  }, []);

  const refreshAll = useCallback((s: Settings, sp: Spot[], cached: Record<string, CacheRow>, force: boolean) => {
    const at = placeOf(s);
    const place = `${at.lat},${at.lng}`;
    const start = (key: string, what: string, job: () => Promise<CacheRow>) => {
      if (force || flying.current.get(key) !== what) run(key, job, what);
    };
    const f = cached.forecast;
    if (force || !near(f, at) || Date.now() - f.fetchedAt > REFRESH_HOURS.forecast * HOUR) {
      start('forecast', place, () => loadForecast(at));
    }
    for (const st of stationsFor(sp)) {
      const key = tideKey(st), t = cached[key];
      // Copies saved before yesterday was included cannot place this morning's water level.
      const short = !!t && !covers(parseTides(t.data), addDays(todayIn(TIMEZONE), -1));
      if (force || !t || short || Date.now() - t.fetchedAt > REFRESH_HOURS.tides * HOUR) start(key, '', () => refreshTides(st));
    }
    // Every spot's own forecast, in one request; refetched when old or when the spot list moves.
    const sf = cached[SPOT_FORECASTS];
    const want = [...new Set(sp.map(pointKey))].sort().join('|');
    const have = sf ? [...((sf.data as { keys: string[] }).keys ?? [])].sort().join('|') : '';
    if (sp.length && (force || !sf || want !== have || Date.now() - sf.fetchedAt > REFRESH_HOURS.forecast * HOUR)) {
      start(SPOT_FORECASTS, want, () => refreshSpotForecasts(sp));
    }
    const b = cached.birds;
    if (s.ebirdKey && (force || !near(b, at) || Date.now() - b.fetchedAt > REFRESH_HOURS.birds * HOUR)) {
      start('birds', `${place},${s.ebirdKey}`, () => refreshBirds(at.lat, at.lng, s.ebirdKey));
    }
    // While visiting, the busiest eBird hotspots near that place join Where to go.
    const hv = cached[HOTSPOTS_VISIT];
    if (s.visit && s.ebirdKey && (force || !near(hv, at) || Date.now() - hv.fetchedAt > 24 * HOUR)) {
      start(HOTSPOTS_VISIT, `${place},${s.ebirdKey}`, () => refreshHotspots(at.lat, at.lng, s.ebirdKey, HOTSPOTS_VISIT));
    }
  }, [run]);

  // The newest settings, so a slow ZIP lookup finishing late cannot undo a change made meanwhile.
  const latest = useRef<Settings | null>(null);
  const edits = useRef(0);
  useEffect(() => { latest.current = settings; }, [settings]);

  // Show whatever is cached straight away, then refresh anything old.
  useEffect(() => {
    let live = true;
    const check = async () => {
      const before = edits.current;
      const read = await Promise.all([loadSettings(), db.spots.toArray(), db.cache.toArray()]).catch(() => null);
      if (!live) return;
      setNoStorage(!read);
      if (!read) return;
      const [stored, sp, cache] = read;
      // A setting changed while this was reading is newer than what was read.
      const s = edits.current === before || !latest.current ? stored : latest.current;
      const cached = Object.fromEntries(cache.map((r) => [r.source, r]));
      setSettings(s);
      setSpots(sp);
      setRows((prev) => ({ ...cached, ...prev }));
      setLoaded(true);
      refreshAll(s, sp, cached, false);
    };
    check();
    const onVisible = () => { if (document.visibilityState === 'visible') { setClock(Date.now()); check(); } };
    document.addEventListener('visibilitychange', onVisible);
    addEventListener('online', check);
    // Left open, the app still moves on: finished windows and midnight each minute, old data every quarter hour.
    let ticks = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setClock(Date.now());
      if (++ticks % 15 === 0) check();
    }, 60000);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      removeEventListener('online', check);
    };
  }, [refreshAll]);

  const update = async (patch: Partial<Settings>) => {
    const settings = latest.current;
    if (!settings) return;
    const next = { ...settings, ...patch };
    latest.current = next;
    edits.current++;
    setSettings(next);
    await saveSettings(patch);
    const was = placeOf(settings), at = placeOf(next);
    const moved = was.lat !== at.lat || was.lng !== at.lng;
    const place = `${at.lat},${at.lng}`, keyed = `${place},${next.ebirdKey}`;
    if (moved) run('forecast', () => loadForecast(at), place);
    if (next.ebirdKey && (moved || next.ebirdKey !== settings.ebirdKey)) run('birds', () => refreshBirds(at.lat, at.lng, next.ebirdKey), keyed);
    if (next.visit && next.ebirdKey && (moved || !near(rows[HOTSPOTS_VISIT], at))) {
      run(HOTSPOTS_VISIT, () => refreshHotspots(at.lat, at.lng, next.ebirdKey, HOTSPOTS_VISIT), keyed);
    }
  };

  /** Plan from another place, or pass null to go back to home. Remembers the last three places. */
  const visit = (p: Place | null) => {
    const past = latest.current?.recentVisits ?? [];
    const recentVisits = p ? [p, ...past.filter((r) => r.zip !== p.zip)].slice(0, 3) : past;
    return update({ visit: p, recentVisits });
  };

  const reloadSpots = async () => {
    const sp = await db.spots.toArray();
    setSpots(sp);
    if (settings) refreshAll(settings, sp, rows, false); // fetch tides for any new station
  };

  // Everything below is worked out from the raw cached data each time the screen draws.
  const now = nowIn(TIMEZONE, new Date(clock));
  const today = dayOf(now);
  const forecast = rows.forecast ?? null;
  // A cached copy that cannot be read counts as no forecast, never as a blank app.
  const f = useMemo(() => { try { return forecast ? parseForecast(forecast.data) : null; } catch { return null; } }, [forecast]);
  const weights = useMemo(() => (settings ? weightsOf(settings) : null), [settings?.weights]);
  const week = useMemo(() => (f && settings ? weekFrom(f, forecast!.fetchedAt, now, scheduleOf(settings), weights!) : []), [f, today, now, forecast, settings?.scheduleMode, settings?.shiftAnchor, settings?.workDays, weights]);
  const sfRow = rows[SPOT_FORECASTS] ?? null;
  const spotForecasts = useMemo(() => {
    const m = new Map<string, Forecast>();
    const d = sfRow?.data as { keys: string[]; results: unknown[] } | undefined;
    d?.keys.forEach((k, i) => { try { m.set(k, parseForecast(d.results[i])); } catch { /* skip a bad entry */ } });
    return m;
  }, [sfRow]);
  const best = useMemo(() => bestOpenWindow(week), [week]);
  const tags = useMemo(() => (f ? frontTags(f) : {}), [f]);
  const tides = useMemo<TideMap>(() => {
    const m: TideMap = {};
    for (const [k, r] of Object.entries(rows)) if (k.startsWith('tides:')) m[k.slice(6)] = parseTides(r.data);
    return m;
  }, [rows]);

  const here = settings ? placeOf(settings) : null;
  // Sightings count only while a key is set, and only near the place being planned from.
  const birdRow = here && near(rows.birds, here) ? rows.birds : null;
  const birds = useMemo(() => (birdRow && settings?.ebirdKey && here
    ? analyseBirds(birdRow.data as Report[], now, { lat: here.lat, lng: here.lng, spots, visiting: here.visiting })
    : null), [birdRow, now, settings?.ebirdKey, here?.lat, here?.lng, here?.visiting, spots]);
  const hvRow = rows[HOTSPOTS_VISIT];
  const visitSpots = useMemo<Spot[]>(() => {
    if (!settings?.visit || !settings.ebirdKey || !near(hvRow, settings.visit)) return [];
    const v = settings.visit;
    return rankHotspots(hvRow.data as any, v, spots, VISIT_HOTSPOTS, settings.maxDrive)
      .map((h) => ({ name: h.name, type: `eBird hotspot near ${v.name}`, lat: h.lat, lng: h.lng, driveMin: h.driveMin, tidal: false }));
  }, [hvRow, settings?.visit, settings?.ebirdKey, settings?.maxDrive, spots]);

  // What is old, missing or from another place; shown on the main screen and on each day's page.
  const source = (key: string) => ({ row: rows[key], ...status[key] });
  const notes = here ? notesFor({
    now: clock, here,
    forecast: source('forecast'), spotForecasts: source(SPOT_FORECASTS),
    tides: stationsFor(spots).map((st) => source(tideKey(st))),
    birds: settings?.ebirdKey ? source('birds') : null,
    hotspots: settings?.visit && settings.ebirdKey ? source(HOTSPOTS_VISIT) : null,
  }) : [];

  const detailDay = week.find((d) => dayId(d.date) === hash);
  const openDay = (date: string) => { setFocus(date); fromHome.current = true; location.hash = dayId(date); };
  const goHome = () => {
    if (fromHome.current) { fromHome.current = false; history.back(); } else location.hash = '';
  };
  // The browser back button leaves the detail page without our button; keep the flag honest.
  useEffect(() => { if (!detailDay) fromHome.current = false; }, [detailDay]);
  useEffect(() => { if (detailDay) setFocus(detailDay.date); }, [detailDay]);

  const model: Model = { settings: settings!, forecast: f, week, best, spots, tides, today, birds, birdRow, tags, weights: weights!, spotForecasts, visitSpots };

  return (
    <>
      <Splash />
      <div className="wrap">
        {!loaded || !settings ? (noStorage && <p className="empty">Aerie cannot use this browser's storage, so it cannot start. Close private browsing or free some space, then open it again.</p>) : hash.split('/')[0] === 'settings' ? (
          <SettingsScreen settings={settings} spots={spots} rows={rows} status={status} stations={stationsFor(spots)}
            section={hash.split('/')[1]} onBack={() => { if (history.state?.inApp) history.back(); else location.hash = ''; }}
            onSave={update} onSpotsChanged={reloadSpots}
            onRefresh={(key) => key === 'forecast' ? run(key, () => loadForecast(here!))
              : key === SPOT_FORECASTS ? run(key, () => refreshSpotForecasts(spots))
              : key === HOTSPOTS ? run(key, () => refreshHotspots(settings.lat, settings.lng, settings.ebirdKey))
              : key === 'birds' ? run(key, () => refreshBirds(here!.lat, here!.lng, settings.ebirdKey))
              : run(key, () => refreshTides(key.slice(6)))} />
        ) : detailDay && f ? (
          <Detail model={model} day={detailDay} notes={notes} birdStatus={status.birds} onBack={goHome} onMaxDrive={(maxDrive) => update({ maxDrive })} />
        ) : (
          <Home model={model} notes={notes} busy={!!status.forecast?.busy} failed={!!status.forecast?.failed}
            focus={focus} onFocus={setFocus} onOpen={openDay} onVisit={visit} onRetry={() => refreshAll(settings, spots, rows, true)} />
        )}
      </div>
    </>
  );
}

export type Model = {
  settings: Settings;
  forecast: ReturnType<typeof parseForecast> | null;
  week: ReturnType<typeof weekFrom>;
  best: ReturnType<typeof bestOpenWindow>;
  spots: Spot[];
  tides: TideMap;
  today: string;
  /** Sightings that passed the filter, or null when there is no key or no data yet. */
  birds: BirdGroup[] | null;
  birdRow: CacheRow | null;
  /** Cold front tags by date. */
  tags: Record<string, string[]>;
  weights: ReturnType<typeof weightsOf>;
  /** Each spot's own forecast, by pointKey. */
  spotForecasts: Map<string, Forecast>;
  /** eBird hotspots near a visited place, shown in Where to go while visiting. */
  visitSpots: Spot[];
};
