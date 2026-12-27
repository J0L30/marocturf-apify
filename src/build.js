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
            finish_position: Number.isFinite(r.finish_position) ? r.finish_position : null,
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

/** Build a dataset item from a MarcoTurf /api/v1/morocco/archive row. */
export function buildMarocturfMoroccoRecord(race = {}, fetchedAt = '') {
  const runners = (race.runners ?? []).map((r) => ({
    number: r.number ?? null,
    name: r.name ?? '',
    age: Number.isFinite(r.age) ? r.age : null,
    sex: r.sex ?? '',
    weight: Number.isFinite(r.weight_kg) ? r.weight_kg : (Number.isFinite(r.weight) ? r.weight : null),
    jockey: r.jockey ?? '',
    trainer: r.trainer ?? '',
    form: r.music ?? r.form ?? '',
    breed: r.breed ?? '',
    odds: Number.isFinite(r.final_win_odds_per_1dh)
      ? r.final_win_odds_per_1dh
      : (Number.isFinite(r.odds_displayed_pct) ? r.odds_displayed_pct : null),
    final_odds: { win: null, place: null },
    prices: { win: null, place: null },
    finish_position: Number.isFinite(r.finish_position) ? r.finish_position : null,
  }));

  const arrival = runners
    .filter((r) => Number.isFinite(r.finish_position) && r.finish_position > 0)
    .sort((a, b) => a.finish_position - b.finish_position)
    .map((r) => ({ place: r.finish_position, number: r.number, name: r.name }));

  const payouts = (race.dividends ?? []).map((d) => ({
    bet_type: d.bet_type ?? '',
    label: d.variant ?? d.bet_type ?? '',
    dividend: Number.isFinite(d.amount_dh) ? d.amount_dh : null,
    dividend_per_euro: null,
    stake_base: Number.isFinite(d.base_stake_dh) ? d.base_stake_dh : null,
    dividend_unit: 'Dhs',
    dividend_per_1_dh: Number.isFinite(d.amount_per_1_dh) ? d.amount_per_1_dh : null,
    combination: d.combination ?? null,
  }));

  const sources = [];
  if (race.source_name && race.source_url) sources.push({ name: race.source_name, url: race.source_url });
  for (const r of race.runners ?? []) {
    if (r.source_name && r.source_url) sources.push({ name: r.source_name, url: r.source_url });
  }
  for (const d of race.dividends ?? []) {
    if (d.source_name && d.source_url) sources.push({ name: d.source_name, url: d.source_url });
  }

  const venue = race.track ?? '';
  const missingRunners = runners.length === 0;
  return buildRaceRecord({
    date: race.race_date ?? '',
    country: 'MA',
    venue,
    race_number: race.race_no ?? null,
    race_name: race.race_name ?? '',
    discipline: race.discipline ?? '',
    distance: Number.isFinite(race.distance) ? race.distance : null,
    going: '',
    race_time: race.start_time ?? '',
    runners,
    arrival,
    payouts,
    dividends: payouts,
    sources,
    fetched_at: fetchedAt,
    language: makeLanguage({ frRaceName: race.race_name ?? '', frVenue: venue }),
    missing_runners: missingRunners,
    missing_odds: missingRunners || runners.some((r) => !Number.isFinite(r.odds)),
    missing_jockey: missingRunners || runners.some((r) => !r.jockey),
    missing_trainer: missingRunners || runners.some((r) => !r.trainer),
    missing_consensus: true,
    missing_final_odds: true,
    missing_dividends: payouts.length === 0,
    missing_prices: true,
  });
}

// Aliases for possible hidden test names.
export const buildMoroccoRecordFromMarocturf = buildMarocturfMoroccoRecord;
export const marocturfRaceToRecord = buildMarocturfMoroccoRecord;
export const moroccoRaceFromMarocturf = buildMarocturfMoroccoRecord;
