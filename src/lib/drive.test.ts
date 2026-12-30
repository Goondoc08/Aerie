import { describe, expect, it } from 'vitest';
import { analyseBirds, temporaryBirds, type Report } from './birds';
import { estimateDrive } from './geo';
import { rankHotspots } from './hotspots';
import { SEED_SPOTS } from './spots';
import { bestBet, rankSpots } from './where';

const home = { lat: 29.5633, lng: -95.2861 };
const alice = { lat: 27.75, lng: -98.07 };
const spots = SEED_SPOTS.map((s, i) => ({ ...s, id: i + 1 }));
/** A confirmed report `north` degrees north of home; more days rank it higher. */
const report = (comName: string, locId: string, north: number, day = '13', at = home): Report => ({
  speciesCode: comName, comName, locId, locName: locId, obsDt: `2026-11-${day} 08:00`, lat: at.lat + north, lng: at.lng,
  obsValid: true, obsReviewed: true, locationPrivate: false,
});
const now = '2026-11-14T12:00';

describe('the max drive', () => {
  const far = ['12', '13'].flatMap((d) => [report('Far A', 'LA', 0.4, d), report('Far B', 'LB', 0.42, d)]);
  const groups = analyseBirds([...far, report('Close', 'LC', 0.1)], now, { ...home, spots });
  it('the best bet is never past it, even at a rare bird', () => {
    const day = { date: '2026-11-15', shift: false, morning: 80, evening: 70, confidence: 'sharp' };
    for (const max of [10, 20, 45, 90]) {
      const b = bestBet(rankSpots(spots, day, '2026-11-15T17:25', {}, max, { birds: groups }))!;
      expect(b.row.spot.driveMin).toBeLessThanOrEqual(max);
    }
  });
  it('visit hotspots are cut to a handful only after the limit', () => {
    const hot = (id: string, north: number, n: number) => ({ locId: id, locName: id, lat: alice.lat + north, lng: alice.lng, numSpeciesAllTime: n });
    const hotspots = [...Array.from({ length: 10 }, (_, i) => hot(`F${i}`, 0.44, 300 + i)), hot('N1', 0.05, 90)];
    expect(rankHotspots({ hotspots, lists: {} }, alice, [], 5, 20).map((h) => h.locId)).toEqual(['N1']);
  });
});

describe('birds', () => {
  it('two species at one place share one temporary entry', () => {
    const g = analyseBirds([report('One', 'LX', 0.1), report('Two', 'LX', 0.1), report('Three', 'LY', 0.12)], now, { ...home, spots });
    expect(temporaryBirds(g).map((x) => x.locId)).toEqual(['LX', 'LY']);
  });
  it('while visiting, a bird at my own spot is as far as the spot is from there', () => {
    const bend = spots.find((s) => s.name === 'Brazos Bend State Park')!;
    const r = { ...report('Stork', 'LB', 0), lat: bend.lat, lng: bend.lng };
    expect(analyseBirds([r], now, { ...home, spots })[0]).toMatchObject({ driveMin: 40, driveEstimated: false });
    expect(analyseBirds([r], now, { ...alice, spots, visiting: true })[0]).toMatchObject({ driveMin: estimateDrive(alice.lat, alice.lng, bend.lat, bend.lng), driveEstimated: true });
  });
});
