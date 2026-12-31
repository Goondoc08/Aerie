// Everything Nicholas is likely to tune lives here: weights, windows, thresholds.

export const HOME_DEFAULT = { lat: 29.5633, lng: -95.2861 };
export const TIMEZONE = 'America/Chicago';
export const DAYS_SHOWN = 9;

export const WINDOWS = {
  morningHours: [7, 8, 9, 10],
  // Evening = this many hourly forecast marks before sunset.
  eveningHourCount: 3,
};

export const SCORING = {
  start: 100,
  windFreeMph: 6, // average sustained wind allowed before points come off
  windPerMph: 5,
  gustFreeMph: 20, // highest gust allowed before points come off
  gustPerMph: 1.5,
  rainPerPercent: 0.6, // per point of the window's highest rain chance
  cloudHeavyAbove: 80,
  cloudHeavyPenalty: 12,
  cloudPartFrom: 30,
  cloudPartPenalty: 6,
};

export type Weights = { -readonly [K in keyof typeof SCORING]: number };

export const VERDICTS = [
  { min: 80, word: 'Go' },
  { min: 65, word: 'Decent' },
  { min: 45, word: 'Marginal' },
  { min: 0, word: 'Skip' },
] as const;
export type VerdictWord = (typeof VERDICTS)[number]['word'];

export const TIDE = {
  // The hours in which a low tide's time is worth showing beside the score.
  morningFromHour: 5,
  morningToHour: 11,
  eveningFromHour: 13, // evening window runs from here to sunset
  // Points for a tidal spot come from the average predicted water level (feet above MLLW) over the scored hours.
  goodAtOrBelowFt: 0.3,
  goodBonus: 8,
  poorAboveFt: 0.7,
  poorPenalty: 8,
  highAboveFt: 1.1,
  highPenalty: 15,
  homeStation: '8771450', // Galveston Pier 21, used for the low tide line on each card
};

export const SHIFT = {
  anchorDate: '2026-11-14', // first day of a shift pair
  cycleDays: 6,
  shiftDays: 2,
};

// How far ahead a score can be trusted, day 1 being the day the forecast was made. Measured on 93 daily
// forecasts from Sep 28 to Dec 29, 2026 for Pearland, against the score each window had on its own day.
// Average miss: day 1, 6 points; day 3, 11; day 4, 13; day 6, 16; day 7, 19; day 9, 24. Guessing a typical
// day every time misses by 16, so from day 7 the score tells you nothing. From April
// to September mornings were about as good; evenings from day 3 on read about 18 points too low, as the
// longer-range forecast has more wind.
export const CONFIDENCE = [
  { throughDay: 3, label: 'sharp', means: 'good to plan on' },
  { throughDay: 6, label: 'rough', means: 'often 15 points out' },
  { throughDay: Infinity, label: 'a guess', means: 'too far ahead to trust' },
];

export const DRIVE = { min: 10, max: 90, step: 5, default: 45, minutesPerMile: 1.5 };

export const BIRDS = {
  radiusKm: 50,
  backDays: 7,
  maxAgeDays: 4,
  lingeringDays: 3,
  returningDays: 2,
  affectsNextDays: 4,
  maxTemporary: 2,
  atSpotKm: 2, // a report this close to one of my spots counts as "at" that spot
};

export const REFRESH_HOURS = { forecast: 3, tides: 24, birds: 6, staleBanner: 6 };

// Cold front rule (phase 4). A day is tagged "Cold front passing" when all three hold:
// its highest rain chance reaches rainAtLeast, its highest gust reaches gustAtLeast, and the wind
// swings into the north arc (northFrom through 0 to northTo degrees) from outside it, turning by at
// least minSwing degrees. The hours compared run from noon the day before to the end of the day.
// "First clear morning behind the front" is the first morning within lookAheadDays after a front
// day whose 7-10 AM window averages at most clearMaxWind mph and under clearMaxCloud % cloud, with
// rain chance under clearMaxRain %.
export const FRONT = {
  rainAtLeast: 40,
  gustAtLeast: 25,
  northFrom: 300,
  northTo: 50,
  minSwing: 30,
  lookAheadDays: 3,
  clearMaxWind: 10,
  clearMaxCloud: 30,
  clearMaxRain: 15,
};

// BirdCast link, shown in spring and fall migration (month-day ranges, inclusive).
export const BIRDCAST = {
  url: 'https://dashboard.birdcast.org/region/US-TX-039', // Brazoria County nightly migration dashboard
  seasons: [
    { name: 'Spring', from: '03-01', to: '06-15' },
    { name: 'Fall', from: '08-01', to: '11-15' },
  ],
};
