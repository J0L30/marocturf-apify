import { buildRaceRecord, dedupeSources, makeLanguage } from '../build.js';
import { USER_AGENT } from '../http.js';

export const MOROCTURF_API_SOURCE_NAME = 'MarcoTurf API';

export class MoroccoApiError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'MoroccoApiError';
    this.status = status;
  }
}

/** Read the MarcoTurf API URL and key from env. Returns null when either is missing. */
export function loadMoroccoApiConfig(env = process.env) {
  const url = String(env?.MAROCTURF_API_URL ?? '').trim().replace(/\/+$/, '');
  const key = String(env?.MAROCTURF_API_KEY ?? '').trim();
  if (!url || !key) return null;
  return { url, key };
}

export function moroccoApiUrl(baseUrl, date, days = 1) {
  const base = String(baseUrl ?? '').trim().replace(/\/+$/, '');
  const n = Number.isInteger(days) && days >= 1 ? days : 1;
  return `${base}/api/v1/morocco/races?date=${encodeURIComponent(date)}&days=${n}`;
}

/** Call the MarcoTurf API and return the bare JSON array. The key is never logged. */
export async function fetchMoroccoApiRaces({
  baseUrl,
  apiKey,
  date,
  days = 1,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30000,
} = {}) {
  const url = moroccoApiUrl(baseUrl, date, days);
  let res;
  try {
    res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', 'X-API-Key': apiKey },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new MoroccoApiError(`MarcoTurf API request failed for ${url}: ${err?.message ?? err}`);
  }
  if (!res.ok) {
    const hint =
      res.status === 401
        ? ' (check MAROCTURF_API_KEY)'
        : res.status === 429
          ? ' (hourly limit reached)'
          : '';
    throw new MoroccoApiError(`MarcoTurf API returned HTTP ${res.status}${hint} for ${url}`, res.status);
  }
  let body;
  try {
    body = await res.json();
  } catch {
    throw new MoroccoApiError(`MarcoTurf API returned invalid JSON for ${url}`, res.status);
  }
  if (!Array.isArray(body)) {
    throw new MoroccoApiError(`MarcoTurf API returned a non-array body for ${url}`, res.status);
  }
  return body;
}

/**
 * Choose the Morocco data path.
 * auto: API when env is set and the call works, else scrape (fallbackReason says why).
 * api: API only; throw a clear error on missing env or any API error.
 * scrape: scrape only.
 */
export async function resolveMoroccoSource({
  dataSource = 'auto',
  env = process.env,
  date,
  days = 1,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (dataSource === 'scrape') return { path: 'scrape', items: null, apiUrl: '', fallbackReason: '' };
  const config = loadMoroccoApiConfig(env);
  if (!config) {
    if (dataSource === 'api') {
      throw new MoroccoApiError(
        'data_source "api" needs MAROCTURF_API_URL and MAROCTURF_API_KEY environment variables',
      );
    }
    return { path: 'scrape', items: null, apiUrl: '', fallbackReason: 'env_missing' };
  }
  const apiUrl = moroccoApiUrl(config.url, date, days);
  try {
    const items = await fetchMoroccoApiRaces({ baseUrl: config.url, apiKey: config.key, date, days, fetchImpl });
    return { path: 'api', items, apiUrl, fallbackReason: '' };
  } catch (err) {
    if (dataSource === 'api') {
      throw new MoroccoApiError(`data_source "api": ${err?.message ?? err}`, err?.status ?? null);
    }
    return { path: 'scrape', items: null, apiUrl, fallbackReason: err?.message ?? String(err) };
  }
}

/** "CasaCourses (casacourses.com)" -> "CasaCourses (via MarcoTurf API)". */
export function viaApiSourceName(sourceName) {
  const raw = String(sourceName ?? '').trim();
  if (!raw) return MOROCTURF_API_SOURCE_NAME;
  const m = raw.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  const base = m ? m[1].trim() : raw;
  return `${base} (via MarcoTurf API)`;
}

const BET_LABELS = {
  GAGNANT: 'Gagnant',
  PLACE: 'Placé',
  JUMELE_GAGNANT: 'Jumelé Gagnant',
  JUMELE_PLACE: 'Jumelé Placé',
  TRIO: 'Trio',
  ORDRE: 'Ordre',
  DESORDRE: 'Désordre',
  NOTA: 'Nota',
};

export function mapApiDividends(dividends, { sourceName, sourceUrl }) {
  if (!Array.isArray(dividends)) return [];
  const out = [];
  for (const d of dividends) {
    if (!d || typeof d !== 'object') continue;
    const betType = String(d.bet_type ?? '').trim();
    if (!betType) continue;
    const amount = Number.isFinite(d.amount_dh) ? d.amount_dh : null;
    const stakeBase = Number.isFinite(d.base_stake_dh) ? d.base_stake_dh : null;
    const per1 = Number.isFinite(d.amount_per_1_dh)
      ? d.amount_per_1_dh
      : amount !== null && stakeBase
        ? amount / stakeBase
        : null;
    out.push({
      bet_type: betType,
      label: BET_LABELS[betType.toUpperCase()] ?? betType,
      dividend: amount,
      dividend_per_euro: null,
      stake_base: stakeBase,
      dividend_unit: 'Dhs',
      dividend_per_1_dh: per1,
      source: sourceName,
      source_url: sourceUrl,
      raw_value: amount,
      confidence: amount !== null ? 1 : 0.5,
    });
  }
  return out;
}

/** Keep named runners only when the API publishes them. Never invent a name. */
export function mapApiRunners(runners, missingRunnersFlag = false) {
  const arrival = (Array.isArray(runners) ? runners : [])
    .filter((r) => Number.isFinite(r?.finish_position) && r.finish_position > 0)
    .map((r) => ({
      place: r.finish_position,
      number: Number.isFinite(r.number) ? r.number : null,
      name: typeof r?.name === 'string' ? r.name.trim() : '',
    }))
    .sort((a, b) => a.place - b.place);
  if (missingRunnersFlag === true || !Array.isArray(runners)) {
    return { runners: null, arrival, missingRunners: true };
  }
  const hasNamed = runners.some((r) => typeof r?.name === 'string' && r.name.trim() !== '');
  if (!runners.length || !hasNamed) return { runners: null, arrival, missingRunners: true };
  const mapped = runners.map((r) => ({
    number: Number.isFinite(r?.number) ? r.number : null,
    name: typeof r?.name === 'string' ? r.name.trim() : '',
    age: null,
    sex: '',
    weight: null,
    jockey: '',
    trainer: '',
    form: '',
    breed: '',
    odds: Number.isFinite(r?.odds) ? r.odds : null,
    final_odds: { win: null, place: null },
    prices: { win: null, place: null },
  }));
  return { runners: mapped, arrival, missingRunners: false };
}

/** Map one MarcoTurf API item to the current actor race item shape. */
export function buildMoroccoApiRecord({ item = {}, fetchedAt = '', apiUrl = '' } = {}) {
  const rawSourceName = String(item.source_name ?? '').trim();
  const sourceName = viaApiSourceName(rawSourceName);
  const sourceUrl = String(item.source_url ?? '').trim();
  const { runners, arrival, missingRunners } = mapApiRunners(item.runners, item.missing_runners);
  const payouts = mapApiDividends(item.dividends, { sourceName, sourceUrl });
  const venue = String(item.track ?? '');
  const raceName = String(item.name ?? '');
  return buildRaceRecord({
    date: item.race_date ?? '',
    country: 'MA',
    venue,
    race_number: Number.isFinite(item.race_no) ? item.race_no : null,
    race_name: raceName,
    discipline: item.discipline ?? '',
    distance: Number.isFinite(item.distance) ? item.distance : null,
    going: '',
    race_time: '',
    runners,
    arrival,
    payouts,
    dividends: payouts,
    sources: dedupeSources([
      { name: sourceName, url: sourceUrl },
      { name: MOROCTURF_API_SOURCE_NAME, url: apiUrl },
    ]),
    fetched_at: fetchedAt,
    language: makeLanguage({ frRaceName: raceName, frVenue: venue }),
    missing_runners: missingRunners,
    missing_odds: missingRunners || (runners ?? []).some((r) => !Number.isFinite(r?.odds)),
    missing_jockey: missingRunners || (runners ?? []).some((r) => !r?.jockey),
    missing_trainer: missingRunners || (runners ?? []).some((r) => !r?.trainer),
    missing_consensus: true,
    missing_final_odds: true,
    missing_dividends: payouts.length === 0,
    missing_prices: true,
    source: sourceName,
    source_url: sourceUrl,
    confidence: payouts.length ? 0.8 : 0.4,
  });
}
