import { compactDate, mapPmuCountry, mapSex, normalizeDiscipline, toIso } from '../normalize.js';

export const PMU_BASE = 'https://online.turfinfo.api.pmu.fr/rest/client/61';
export const PMU_SOURCE_NAME = 'PMU (online.turfinfo.api.pmu.fr)';

export function pmuProgrammeUrl(dateIso) {
  return `${PMU_BASE}/programme/${compactDate(dateIso)}`;
}

export function pmuParticipantsUrl(dateIso, reunionNumber, raceNumber) {
  return `${pmuProgrammeUrl(dateIso)}/R${reunionNumber}/C${raceNumber}/participants`;
}

export function pmuRapportsUrl(dateIso, reunionNumber, raceNumber) {
  return `${pmuProgrammeUrl(dateIso)}/R${reunionNumber}/C${raceNumber}/rapports-definitifs`;
}

/** Turning order from PMU ([[3],[8],...] or [3,8,...]) -> [3, 8, ...]. */
export function parseArrivalNumbers(ordreArrivee) {
  if (!Array.isArray(ordreArrivee)) return [];
  return ordreArrivee
    .map((entry) => (Array.isArray(entry) ? Number(entry[0]) : Number(entry)))
    .filter((n) => Number.isFinite(n));
}

/**
 * Parse the PMU programme JSON into normalized meetings.
 * No field is invented: missing values stay empty or null.
 */
export function parsePmuProgramme(json) {
  const reunions = json?.programme?.reunions;
  if (!Array.isArray(reunions)) return [];
  return reunions.map((r) => {
    const courses = Array.isArray(r?.courses) ? r.courses : [];
    return {
      source: 'pmu',
      reunion_number: r?.numOfficiel ?? r?.numReunion ?? null,
      country: mapPmuCountry(r?.pays),
      pmu_country_code: r?.pays?.code ?? '',
      country_label: r?.pays?.libelle ?? '',
      venue: r?.hippodrome?.libelleCourt ?? r?.hippodrome?.libelleLong ?? '',
      venue_long: r?.hippodrome?.libelleLong ?? '',
      races: courses.map((c) => ({
        race_number: c?.numOrdre ?? c?.numExterne ?? null,
        reunion_number: r?.numOfficiel ?? c?.numReunion ?? null,
        race_name: c?.libelle ?? '',
        discipline: normalizeDiscipline(c?.discipline, c?.specialite),
        distance: Number.isFinite(c?.distance) ? c.distance : null,
        going: c?.terrain ?? c?.going ?? '',
        race_time: toIso(c?.heureDepart),
        pmu_status: c?.statut ?? '',
        is_finished: Boolean(c?.arriveeDefinitive) || parseArrivalNumbers(c?.ordreArrivee).length > 0,
        arrival_numbers: parseArrivalNumbers(c?.ordreArrivee),
      })),
    };
  });
}

function oddsFromParticipant(p) {
  const direct = p?.dernierRapportDirect?.rapport;
  if (Number.isFinite(direct) && direct > 0) return direct;
  const ref = p?.dernierRapportReference?.rapport;
  if (Number.isFinite(ref) && ref > 0) return ref;
  return null;
}

/** Parse PMU participants JSON into runner objects. Non-starters are dropped. */
export function parsePmuParticipants(json) {
  const list = Array.isArray(json?.participants) ? json.participants : [];
  return list
    .filter((p) => p && (p.statut === undefined || p.statut === null || p.statut === 'PARTANT'))
    .map((p) => ({
      number: Number.isFinite(p.numPmu) ? p.numPmu : null,
      name: p.nom ?? '',
      age: Number.isFinite(p.age) ? p.age : null,
      sex: mapSex(p.sexe),
      // PMU publishes the weight in units of 100 g (610 -> 61.0 kg).
      weight: Number.isFinite(p.handicapPoids) ? Math.round(p.handicapPoids) / 10 : null,
      jockey: p.driver ?? p.jockey ?? '',
      trainer: p.entraineur ?? '',
      form: p.musique ?? '',
      odds: oddsFromParticipant(p),
      arrival_place: Number.isFinite(p.ordreArrivee) ? p.ordreArrivee : null,
    }));
}

/**
 * Parse PMU definitive payouts. Values are published in centi-euros (420 -> 4.20 EUR).
 * Zero dividends and duplicate lines are dropped.
 */
export function parsePmuRapports(json) {
  if (!Array.isArray(json)) return [];
  const out = [];
  const seen = new Set();
  for (const pool of json) {
    const stakeBase = Number.isFinite(pool?.miseBase) ? pool.miseBase / 100 : null;
    const unit = pool?.dividendeUnite ?? '';
    for (const line of Array.isArray(pool?.rapports) ? pool.rapports : []) {
      if (!Number.isFinite(line?.dividende) || line.dividende <= 0) continue;
      const label = line.libelle ?? pool?.typePari ?? '';
      const dividend = line.dividende / 100;
      const key = `${pool?.typePari ?? ''}|${label}|${dividend}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        bet_type: pool?.typePari ?? '',
        label,
        dividend,
        dividend_per_euro: Number.isFinite(line?.dividendePourUnEuro) ? line.dividendePourUnEuro / 100 : null,
        stake_base: stakeBase,
        dividend_unit: unit,
      });
    }
  }
  return out;
}
