import { PMU_SOURCE_NAME, pmuProgrammeUrl } from './sources/pmu.js';

/** Language fields for race name and venue. Empty string = not published by the source. */
export function makeLanguage({
  frRaceName = '',
  frVenue = '',
  enRaceName = '',
  enVenue = '',
  arRaceName = '',
  arVenue = '',
} = {}) {
  return {
    fr: { race_name: frRaceName, venue: frVenue },
    en: { race_name: enRaceName, venue: enVenue },
    ar: { race_name: arRaceName, venue: arVenue },
  };
}

/** Remove duplicate sources (same name and url). */
export function dedupeSources(sources) {
  const out = [];
  const seen = new Set();
  for (const s of sources ?? []) {
    if (!s || !s.name || !s.url) continue;
    const key = `${s.name}|${s.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: s.name, url: s.url });
  }
  return out;
}

/** Finishing order from runners that carry arrival_place. Empty when none do. */
export function arrivalFromRunners(runners) {
  const placed = (runners ?? [])
    .filter((r) => Number.isFinite(r?.arrival_place) && r.arrival_place > 0)
    .sort((a, b) => a.arrival_place - b.arrival_place);
  return placed.map((r) => ({
    place: r.arrival_place,
    number: r.number ?? null,
    name: r.name ?? '',
  }));
}

/** Arrival from a list of numbers and the runner list. Missing names stay ''. */
export function arrivalFromNumbers(numbers, runners) {
  const nameByNumber = new Map((runners ?? []).map((r) => [r.number, r.name ?? '']));
  return (numbers ?? []).map((num, index) => ({
    place: index + 1,
    number: num,
    name: nameByNumber.get(num) ?? '',
  }));
}

/** Build the final dataset item for one race. */
export function buildRaceRecord({
  date,
  country,
  venue,
  race_number,
  race_name,
  discipline,
  distance,
  going,
  race_time,
  runners = [],
  arrival = [],
  payouts = [],
  consensus = [],
  sources = [],
  fetched_at,
  language,
  missing_runners = false,
  missing_odds = false,
  missing_jockey = false,
  missing_trainer = false,
  missing_consensus = false,
  missing_final_odds = false,
  missing_dividends = false,
  missing_prices = false,
  dividends = null,
}) {
  return {
    date,
    country,
    venue: venue ?? '',
    race_number: race_number ?? null,
    race_name: race_name ?? '',
    discipline: discipline ?? '',
    distance: Number.isFinite(distance) ? distance : null,
    going: going ?? '',
    race_time: race_time ?? '',
    runners:
      runners === null
        ? null
        : (runners ?? []).map((r) => ({
            number: r.number ?? null,
            name: r.name ?? '',
            age: Number.isFinite(r.age) ? r.age : null,
            sex: r.sex ?? '',
            weight: Number.isFinite(r.weight) ? r.weight : null,
            jockey: r.jockey ?? '',
            trainer: r.trainer ?? '',
            form: r.form ?? '',
            breed: r.breed ?? '',
            odds: Number.isFinite(r.odds) ? r.odds : null,
            final_odds: r.final_odds ?? { win: null, place: null },
            prices: r.prices ?? { win: null, place: null },
          })),
    arrival: arrival ?? [],
    payouts: payouts ?? [],
    dividends: dividends ?? payouts ?? [],
    consensus: consensus ?? [],
    sources: dedupeSources(sources),
    fetched_at: fetched_at ?? '',
    missing_runners,
    missing_odds,
    missing_jockey,
    missing_trainer,
    missing_consensus,
    missing_final_odds,
    missing_dividends,
    missing_prices,
    language: language ?? makeLanguage(),
  };
}

/** Build a dataset item from a normalized PMU reunion and race. */
export function buildPmuRaceRecord({
  date,
  reunion,
  race,
  runners = [],
  payouts = [],
  dividends = null,
  extraSources = [],
  fetchedAt = '',
}) {
  const programmes = [{ name: PMU_SOURCE_NAME, url: pmuProgrammeUrl(date) }];
  const numbers = race?.arrival_numbers?.length ? race.arrival_numbers : [];
  const arrival = numbers.length
    ? arrivalFromNumbers(numbers, runners)
    : arrivalFromRunners(runners);
  return buildRaceRecord({
    date,
    country: reunion.country,
    venue: reunion.venue,
    race_number: race.race_number,
    race_name: race.race_name,
    discipline: race.discipline,
    distance: race.distance,
    going: race.going,
    race_time: race.race_time,
    runners,
    arrival,
    payouts,
    dividends: dividends ?? payouts,
    sources: [...programmes, ...(extraSources ?? [])],
    fetched_at: fetchedAt,
    language: makeLanguage({
      frRaceName: race.race_name,
      frVenue: reunion.venue_long || reunion.venue,
    }),
  });
}
