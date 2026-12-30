import type { Model } from '../App';
import { TIDE, TIMEZONE } from '../lib/config';
import { birdsApply } from '../lib/birds';
import { clock12, daysBetween, hourOf, monthDay, shortClock, weekday } from '../lib/dates';
import { pointKey } from '../lib/forecast';
import { estimateDrive } from '../lib/geo';
import { compass, confidenceText, dayWindows, morningHours, reason, type DayScore, type Hour } from '../lib/scoring';
import { covers, dayLow, feet } from '../lib/tides';
import { placeOf } from '../lib/settings';
import { clock, sunTimes } from '../lib/twilight';
import { bestBet, rankSpots } from '../lib/where';
import { verdictClass, verdictText } from './Home';

const bare = (t: string) => t.replace(/\s?[AP]M$/, '');

/** A rounded number, or a dash when the forecast left it blank. */
const num = (n: number | null, unit = '') => (n == null ? '–' : `${Math.round(n)}${unit}`);

export function HourTable({ hours, gusts }: { hours: Hour[]; gusts?: boolean }) {
  const label = (h: Hour, last: boolean) => {
    const hr = hourOf(h.time);
    return `${hr % 12 || 12}${last ? (hr < 12 ? ' AM' : ' PM') : ''}`;
  };
  const row = (name: string, cell: (h: Hour) => string) => (
    <tr><td>{name}</td>{hours.map((h) => <td key={h.time}>{cell(h)}</td>)}</tr>
  );
  return (
    <table className="hrs">
      <thead><tr><th></th>{hours.map((h, i) => <th key={h.time}>{label(h, i === hours.length - 1)}</th>)}</tr></thead>
      <tbody>
        {row('Temp', (h) => num(h.temp, '°'))}
        {row('Wind', (h) => h.wind == null || h.windDir == null ? '–' : `${compass(h.windDir)} ${Math.round(h.wind)}`)}
        {gusts && row('Gust', (h) => num(h.gust))}
        {row('Cloud', (h) => num(h.cloud, '%'))}
        {row('Rain', (h) => num(h.rain, '%'))}
      </tbody>
    </table>
  );
}

/** A score, or "Over" once the window has finished today. */
export function Pill({ score, over, small }: { score: number | null; over?: boolean; small?: boolean }) {
  return <span className={`pill${small ? ' sm' : ''} ${over ? 'none' : verdictClass(score)}`}>{over ? 'Over' : verdictText(score)}</span>;
}

export function Window({ name, times, score, over }: { name: string; times: string; score: number | null; over?: boolean }) {
  return (
    <div className="win">
      <div><b>{name}</b><span>{times}</span></div>
      <Pill score={score} over={over} />
    </div>
  );
}

/** Morning and evening time lines, shared by the card and the detail page. */
export function dayTimes(model: Model, date: string) {
  const sun = model.forecast!.days.find((d) => d.date === date)!;
  const at = placeOf(model.settings); // the same place the forecast's sunrise and sunset are for
  const light = sunTimes(date, at.lat, at.lng);
  return {
    sun,
    morning: `first light ${bare(clock(light.firstLight, TIMEZONE))} · sunrise ${shortClock(sun.sunrise)}`,
    evening: `sunset ${shortClock(sun.sunset)} · last light ${bare(clock(light.lastLight, TIMEZONE))}`,
  };
}

export const lowTideText = (model: Model, date: string) => {
  const tides = model.tides[TIDE.homeStation];
  if (!covers(tides, date)) return 'not loaded';
  const low = dayLow(tides, date);
  return low ? `${clock12(low.time)} · ${feet(low.ft)} ft` : 'none this day';
};

/** Spot rows for a day, with sightings on the next four days. Card and detail page share this. */
export function spotRows(model: Model, day: DayScore) {
  const sun = model.forecast!.days.find((d) => d.date === day.date)!;
  const birds = model.birds && birdsApply(daysBetween(model.today, day.date)) ? model.birds : undefined;
  const base = (spot: { lat: number; lng: number }) => {
    const f = model.spotForecasts.get(pointKey(spot));
    return f ? dayWindows(f, day.date, model.weights) : null;
  };
  // While visiting, every drive time is estimated from the visited place, and nearby hotspots join the list.
  const v = model.settings.visit;
  const spots = v
    ? [...model.spots, ...model.visitSpots].map((s) => ({ ...s, driveMin: estimateDrive(v.lat, v.lng, s.lat, s.lng) }))
    : model.spots;
  return rankSpots(spots, day, sun.sunset, model.tides, model.settings.maxDrive, { birds, base, estimated: !!v });
}

/** Unusual birds in range, for the next four days only; null on other days or with no sightings data. */
export function birdCount(model: Model, day: DayScore): number | null {
  if (!model.birds || !birdsApply(daysBetween(model.today, day.date))) return null;
  return model.birds.filter((b) => b.driveMin <= model.settings.maxDrive).length;
}

export function Tags({ tags }: { tags?: string[] }) {
  if (!tags?.length) return null;
  return <div className="tags">{tags.map((t) => <span key={t} className="tag front">{t}</span>)}</div>;
}

export const shortName = (name: string) => name.replace(/ (Nature Center|State Park|Neotropical Bird Sanctuary)$/, '');

export function DayCard({ day, model, onOpen }: { day: DayScore; model: Model; onOpen: () => void }) {
  const t = dayTimes(model, day.date);
  const am = morningHours(model.forecast!, day.date);
  const bet = day.shift ? null : bestBet(spotRows(model, day), day.over);
  const nb = birdCount(model, day);
  return (
    <div className={`card v-${verdictClass(day.morning)}${day.shift ? ' shift' : ''}`} tabIndex={0}
      role="button" aria-label={`${weekday(day.date)} ${monthDay(day.date)}${day.shift ? ', work day' : ''}, morning ${day.over?.morning ? 'over' : verdictText(day.morning)}, evening ${day.over?.evening ? 'over' : verdictText(day.evening)}, open details`}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
      <div className="date">{weekday(day.date)} {monthDay(day.date)}{day.shift && <small>Work day</small>}</div>
      <Window name="Morning" score={day.morning} times={t.morning} over={day.over?.morning} />
      <p className="why">{reason(am, '7', model.weights)}</p>
      <Tags tags={model.tags[day.date]} />
      {am.length > 0 && <HourTable hours={am} />}
      <Window name="Evening" score={day.evening} times={t.evening} over={day.over?.evening} />
      <dl className="kv">
        <dt>Galveston low</dt><dd>{lowTideText(model, day.date)}</dd>
        {!day.shift && <>
          <dt>Best bet</dt>
          <dd className="bet">{bet ? <>{shortName(bet.row.spot.name)}, {bet.which} <Pill score={bet.score} small /></> : day.over?.evening ? 'Today is over' : 'No spots in range'}</dd>
        </>}
        {nb != null && nb > 0 && <><dt>Unusual</dt><dd>{nb} bird{nb > 1 ? 's' : ''} reported in range</dd></>}
      </dl>
      <div className="foot">
        <span className="conf">Forecast: {confidenceText(day.confidence)}</span>
        <span className="more" aria-hidden="true">Details ›</span>
      </div>
    </div>
  );
}
