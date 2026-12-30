// The notices under the title and on each day's page: what is old, missing, or from another place.
import { REFRESH_HOURS } from './config';
import { ago } from './dates';
import type { CacheRow } from './db';

const HOUR = 3600000;

/** Cached data counts as fetched for a place when it is within about a kilometre of it. */
export const near = (r: CacheRow | undefined | null, p: { lat: number; lng: number }): r is CacheRow =>
  !!r && r.lat != null && r.lng != null && Math.abs(r.lat - p.lat) < 0.01 && Math.abs(r.lng - p.lng) < 0.01;

export interface SourceState { row?: CacheRow | null; failed?: boolean; error?: string }

export interface NoteInput {
  now: number;
  here: { name: string; lat: number; lng: number };
  forecast: SourceState;
  spotForecasts: SourceState;
  tides: SourceState[];
  /** Null when there is no eBird key. */
  birds: SourceState | null;
  /** Hotspots near a visited place; null at home or without a key. */
  hotspots: SourceState | null;
}

export function notesFor({ now, here, forecast, spotForecasts, tides, birds, hotspots }: NoteInput): string[] {
  const notes: string[] = [];
  const old = (r: CacheRow, hours: number) => now - r.fetchedAt > hours * HOUR;
  const updated = (r: CacheRow) => `last updated ${ago(r.fetchedAt, now)}`;

  const shown = `these scores are for ${forecast.row?.place ?? 'the last place'}`;
  if (forecast.row && !near(forecast.row, here)) {
    notes.push(forecast.failed ? `The forecast for ${here.name} could not be loaded; ${shown}` : `Loading the forecast for ${here.name}; ${shown}`);
  } else if (forecast.row) {
    if (forecast.failed) notes.push(`Forecast out of date, ${updated(forecast.row)}`);
    else if (old(forecast.row, REFRESH_HOURS.staleBanner)) notes.push(`Forecast from ${ago(forecast.row.fetchedAt, now)}`);
  }

  const sf = spotForecasts.row;
  if (spotForecasts.failed && !sf) notes.push('Spot forecasts could not be loaded; spots use the main forecast');
  else if (sf && (spotForecasts.failed || old(sf, REFRESH_HOURS.staleBanner))) notes.push(`Spot forecasts out of date, ${updated(sf)}`);

  const badTides = tides.filter((t) => t.failed || (t.row && old(t.row, REFRESH_HOURS.tides * 1.5)));
  if (badTides.some((t) => !t.row)) notes.push('Some tides could not be loaded');
  else if (badTides.length) notes.push(`Tides out of date, last updated ${ago(Math.min(...badTides.map((t) => t.row!.fetchedAt)), now)}`);

  if (birds) {
    if (near(birds.row, here)) {
      if (birds.failed) notes.push(`Sightings out of date, ${updated(birds.row)}`);
      else if (old(birds.row, REFRESH_HOURS.staleBanner)) notes.push(`Sightings from ${ago(birds.row.fetchedAt, now)}`);
    } else if (birds.failed) notes.push(`Sightings could not be loaded: ${birds.error ?? 'eBird did not answer'}`);
  }
  if (hotspots?.failed && !near(hotspots.row, here)) notes.push(`Hotspots near ${here.name} could not be loaded`);
  return notes;
}
