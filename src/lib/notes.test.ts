import { describe, expect, it } from 'vitest';
import type { CacheRow } from './db';
import { notesFor, type NoteInput } from './notes';

const now = Date.parse('2026-12-01T18:00:00Z');
const home = { name: 'Pearland, TX', lat: 29.5633, lng: -95.2861 };
const alice = { name: 'Alice, TX', lat: 27.75, lng: -98.07 };
const row = (hoursOld: number, at = home): CacheRow => ({ source: 'x', fetchedAt: now - hoursOld * 3600000, data: null, lat: at.lat, lng: at.lng, place: at.name });
const fresh: NoteInput = { now, here: home, forecast: { row: row(1) }, spotForecasts: { row: row(1) }, tides: [{ row: row(1) }], birds: { row: row(1) }, hotspots: null };
const notes = (o: Partial<NoteInput>) => notesFor({ ...fresh, ...o });

describe('notices', () => {
  it('says nothing when everything is fresh', () => expect(notes({})).toEqual([]));
  it('one failing source is named alone, with its age', () => {
    expect(notes({ forecast: { row: row(30), failed: true } })).toEqual(['Forecast out of date, last updated 30 hours ago']);
    expect(notes({ spotForecasts: { row: row(72), failed: true } })).toEqual(['Spot forecasts out of date, last updated 3 days ago']);
    expect(notes({ tides: [{ row: row(1) }, { row: row(50), failed: true }] })).toEqual(['Tides out of date, last updated 2 days ago']);
    expect(notes({ birds: { row: row(20), failed: true } })).toEqual(['Sightings out of date, last updated 20 hours ago']);
  });
  it('old data is called old even when no refresh has failed', () => {
    expect(notes({ forecast: { row: row(9) }, spotForecasts: { row: row(9) }, birds: { row: row(9) } })).toEqual([
      'Forecast from 9 hours ago', 'Spot forecasts out of date, last updated 9 hours ago', 'Sightings from 9 hours ago',
    ]);
  });
  it('something never loaded is not called out of date', () => {
    expect(notes({ spotForecasts: { failed: true }, tides: [{ row: row(1) }, { failed: true }], birds: { failed: true, error: 'eBird did not accept the key' } })).toEqual([
      'Spot forecasts could not be loaded; spots use the main forecast', 'Some tides could not be loaded', 'Sightings could not be loaded: eBird did not accept the key',
    ]);
  });
  it('another place\'s forecast is named, and its sightings are not called merely old', () => {
    expect(notes({ here: alice, forecast: { row: row(0) }, birds: { row: row(0) } })).toEqual(['Loading the forecast for Alice, TX; these scores are for Pearland, TX']);
    expect(notes({ here: alice, forecast: { row: row(0), failed: true }, birds: { row: row(0), failed: true, error: 'Could not reach eBird' }, hotspots: { failed: true } })).toEqual([
      'The forecast for Alice, TX could not be loaded; these scores are for Pearland, TX',
      'Sightings could not be loaded: Could not reach eBird', 'Hotspots near Alice, TX could not be loaded',
    ]);
  });
});
