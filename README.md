# Aerie

A personal, local-first web app that answers one question: in the next nine days,
which morning or evening is worth going out with the camera, and where.

- `npm install` then `npm run dev` to run it, `npm test` to run the checks, `npm run build` to build.
- Live copy: https://goondoc08.github.io/Aerie/ (rebuilt by `.github/workflows/pages.yml` on every push to main).
- Each published build gets a GitHub Release, such as v1.0.35, and shows the same number at the bottom of Settings. The last part counts up by itself; raise the first two in `package.json` when something worth naming changes.
- Scoring weights, time windows and thresholds are all in `src/lib/config.ts`.
- `aerie-mockup.html`, `aerie-hawk.svg` and `fixtures.json` are the reference files the app is built against.

Phase 1 (weather week) is in place: splash, day strip, day cards, settings, offline cache.
Phase 2 (detail, spots, tides) is in place: day detail pages (#nov-17), spot list with max-drive slider, NOAA tides, tide-adjusted spot scores, best bet.
Tidal spots score by the average predicted water level at their own station over the scored hours (TIDE in config.ts), from NOAA's hourly predictions; stations without those use a curve between high and low. The best window of the week is only picked from the days worth trusting, through day 6.
Phase 3 (unusual birds) is in place: eBird key in Settings (stored on the device only), notable-sightings filter and labels, spot tags, temporary entries, birds panel, card counts.
Phase 4 (fronts and seasons) is in place: cold front and first-clear-morning tags (rule and thresholds in config.ts, FRONT), BirdCast link in spring and fall.
Phase 5 (sharper inputs) is in place: a forecast per spot, the nearest NOAA station per tidal spot (with a finder in the spot editor), eBird hotspot suggestions ranked by recent checklists, and score weights editable in Settings.
Places and schedule: home can be set from a ZIP code (Zippopotam, with Open-Meteo geocoding as fallback); "Plan from another ZIP" on the main screen moves the forecast, birds and drive estimates to that place and adds its busiest eBird hotspots to Where to go; work days can be a rotation, set weekdays, or none.

How far ahead to trust a score: through day 3. Days 4 to 6 are rough, and from day 7 the score does no better than guessing a typical day. This was measured on 93 daily forecasts from Sep 28 to Dec 29, 2026 (CONFIDENCE in config.ts). From April to September mornings held up about as well, but evening scores three or more days out read about 18 points too low.
Finished windows are marked Over and never recommended. Notices on the main screen and each day's page name any source that is old, missing or for another place.
