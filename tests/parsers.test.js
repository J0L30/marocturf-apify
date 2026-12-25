import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  compactDate,
  isValidISODate,
  mapPmuCountry,
  mapSex,
  normalizeCountryInput,
  normalizeDiscipline,
  normalizeForMatch,
  todayISO,
} from '../src/normalize.js';
import {
  parsePmuParticipants,
  parsePmuProgramme,
  parsePmuRapports,
  parsePmuFinalOdds,
  pmuParticipantsUrl,
  pmuProgrammeUrl,
  pmuRapportsUrl,
} from '../src/sources/pmu.js';
import { parseSorecHtml, parseTimeCell } from '../src/sources/sorec.js';
import { parseCasacoursesCpcPrices } from '../src/sources/casacourses.js';
import { parseEquidiaState, equidiaUrl } from '../src/sources/equidia.js';
import { parseLetrotJsonLd } from '../src/sources/letrot.js';
import { PRESS_FEEDS, buildConsensus, buildPressArticles, parseRssItems } from '../src/sources/consensus.js';
import { buildPmuRaceRecord, buildRaceRecord, dedupeSources } from '../src/build.js';
import { buildMoroccoApiRecord, resolveMoroccoSource } from '../src/sources/marocapi.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = (name) => fs.readFileSync(path.join(root, 'fixtures', name), 'utf8');

test('normalize helpers', () => {
  assert.equal(compactDate('2026-12-22'), '22122026');
  assert.equal(todayISO(new Date('2026-12-22T04:00:00Z')), '2026-12-22');
  assert.equal(isValidISODate('2026-12-22'), true);
  assert.equal(isValidISODate('2026-02-30'), false);
  assert.equal(isValidISODate('22-12-2026'), false);
  assert.equal(normalizeCountryInput('ma'), 'MA');
  assert.equal(normalizeCountryInput('xx'), 'ALL');
  assert.equal(mapPmuCountry({ code: 'FRA' }), 'FR');
  assert.equal(mapPmuCountry({ code: 'MAR' }), 'MA');
  assert.equal(mapPmuCountry({ code: 'ESP' }), '');
  assert.equal(normalizeDiscipline('ATTELE', 'TROT_ATTELE'), 'trot');
  assert.equal(normalizeDiscipline('MONTE', 'TROT_MONTE'), 'trot');
  assert.equal(normalizeDiscipline('PLAT', 'PLAT'), 'plat');
  assert.equal(normalizeDiscipline('HAIES', 'HAIES'), 'obstacle');
  assert.equal(normalizeDiscipline('STEEPLE', 'STEEPLE'), 'obstacle');
  assert.equal(normalizeDiscipline('', ''), '');
  assert.equal(mapSex('HONGRES'), 'gelding');
  assert.equal(mapSex('FEMELLES'), 'female');
  assert.equal(mapSex('MALES'), 'male');
  assert.equal(normalizeForMatch("Hercule de Léau"), 'hercule de leau');
});

test('PMU URLs', () => {
  assert.equal(pmuProgrammeUrl('2026-12-22'), 'https://online.turfinfo.api.pmu.fr/rest/client/61/programme/22122026');
  assert.equal(pmuParticipantsUrl('2026-12-22', 1, 3), 'https://online.turfinfo.api.pmu.fr/rest/client/61/programme/22122026/R1/C3/participants');
  assert.equal(pmuRapportsUrl('2026-12-22', 3, 2), 'https://online.turfinfo.api.pmu.fr/rest/client/61/programme/22122026/R3/C2/rapports-definitifs');
});

test('PMU programme fixture: France meetings, disciplines and arrival', () => {
  const reunions = parsePmuProgramme(JSON.parse(fixture('pmu-programme-2026-12-21.json')));
  assert.equal(reunions.length, 2);
  assert.equal(reunions[0].country, 'FR');
  assert.equal(reunions[0].venue, 'DEAUVILLE');
  assert.equal(reunions[0].reunion_number, 1);
  assert.equal(reunions[0].races.length, 1);
  const race = reunions[0].races[0];
  assert.equal(race.race_number, 1);
  assert.equal(race.race_name, 'PRIX DU MONT SAINT-MICHEL');
  assert.equal(race.discipline, 'plat');
  assert.equal(race.distance, 2500);
  assert.equal(race.is_finished, true);
  assert.equal(race.arrival_numbers[0], 3);
  assert.equal(race.going, '');
  assert.match(race.race_time, /^2026-12-21T\d{2}:\d{2}:\d{2}\.000Z$/);
  assert.equal(reunions[1].venue, 'ARGENTAN');
  assert.equal(reunions[1].races[0].discipline, 'trot');
});

test('PMU participants fixture: runners, odds, non-starters dropped', () => {
  const participants = parsePmuParticipants(JSON.parse(fixture('pmu-participants-2026-12-21-R1C1.json')));
  assert.equal(participants.length, 14);
  assert.equal(participants.some((p) => p.name === 'GOLDEN WEAVER'), false);
  const first = participants[0];
  assert.deepEqual(
    { number: first.number, name: first.name, age: first.age, sex: first.sex, weight: first.weight, jockey: first.jockey, trainer: first.trainer, form: first.form, odds: first.odds },
    {
      number: 1,
      name: 'KLIFF BERE',
      age: 6,
      sex: 'gelding',
      weight: 61,
      jockey: 'J.MOUTARD',
      trainer: 'B.AUDOUIN (S)',
      form: '4p6p7p6p1p4p4p1p8p',
      odds: 20,
    },
  );
  const quiet = participants.find((p) => p.number === 3);
  assert.equal(quiet.name, 'QUIET KING');
  assert.equal(quiet.odds, 4.2);
  assert.equal(quiet.arrival_place, 1);
});

test('PMU rapports fixture: payouts in EUR, no zeros, no duplicates', () => {
  const rapportUrl = pmuRapportsUrl('2026-12-21', 1, 1);
  const payouts = parsePmuRapports(JSON.parse(fixture('pmu-rapports-2026-12-21-R1C1.json')), {
    sourceUrl: rapportUrl,
  });
  assert.ok(payouts.length > 5);
  const winner = payouts.find((p) => p.bet_type === 'SIMPLE_GAGNANT' && p.label === 'Simple Gagnant');
  assert.deepEqual(winner, {
    bet_type: 'SIMPLE_GAGNANT',
    label: 'Simple Gagnant',
    dividend: 4.2,
    dividend_per_euro: 4.2,
    stake_base: 2,
    dividend_unit: 'PourUnEuro',
    source: 'PMU (online.turfinfo.api.pmu.fr)',
    source_url: rapportUrl,
    raw_value: 420,
    confidence: 1,
  });
  assert.equal(payouts.every((p) => p.dividend > 0), true);
  const keys = payouts.map((p) => `${p.bet_type}|${p.label}|${p.dividend}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('build PMU race record end to end from fixtures', () => {
  const date = '2026-12-21';
  const reunion = parsePmuProgramme(JSON.parse(fixture('pmu-programme-2026-12-21.json')))[0];
  const race = reunion.races[0];
  const runners = parsePmuParticipants(JSON.parse(fixture('pmu-participants-2026-12-21-R1C1.json')));
  const payouts = parsePmuRapports(JSON.parse(fixture('pmu-rapports-2026-12-21-R1C1.json')), {
    sourceUrl: pmuRapportsUrl(date, 1, 1),
  });
  const record = buildPmuRaceRecord({
    date,
    reunion,
    race,
    runners,
    payouts,
    extraSources: [{ name: 'Le Trot (letrot.com)', url: 'https://letrot.com/courses/programme/2026-12-21/7500' }],
    fetchedAt: '2026-12-22T05:00:00.000Z',
  });
  assert.equal(record.date, '2026-12-21');
  assert.equal(record.country, 'FR');
  assert.equal(record.venue, 'DEAUVILLE');
  assert.equal(record.race_number, 1);
  assert.equal(record.race_name, 'PRIX DU MONT SAINT-MICHEL');
  assert.equal(record.discipline, 'plat');
  assert.equal(record.distance, 2500);
  assert.equal(record.going, '');
  assert.equal(record.runners.length, 14);
  assert.deepEqual(Object.keys(record.runners[0]), ['number', 'name', 'age', 'sex', 'weight', 'jockey', 'trainer', 'form', 'breed', 'odds', 'final_odds', 'prices']);
  assert.deepEqual(record.arrival[0], { place: 1, number: 3, name: 'QUIET KING' });
  assert.equal(record.arrival.length, 14);
  assert.ok(record.payouts.length > 0);
  assert.deepEqual(record.consensus, []);
  assert.deepEqual(record.press_articles, []);
  assert.equal(record.source, 'PMU (online.turfinfo.api.pmu.fr)');
  assert.equal(record.source_url, 'https://online.turfinfo.api.pmu.fr/rest/client/61/programme/21122026');
  assert.equal(record.confidence, 1);
  assert.equal(record.dividends[0].source, 'PMU (online.turfinfo.api.pmu.fr)');
  assert.equal(record.dividends[0].source_url, pmuRapportsUrl(date, 1, 1));
  assert.equal(record.dividends[0].raw_value, 420);
  assert.equal(record.dividends[0].confidence, 1);
  assert.equal(record.sources[0].name, 'PMU (online.turfinfo.api.pmu.fr)');
  assert.equal(record.sources[0].url, 'https://online.turfinfo.api.pmu.fr/rest/client/61/programme/21122026');
  assert.equal(record.sources.some((s) => s.name === 'Le Trot (letrot.com)'), true);
  assert.equal(record.fetched_at, '2026-12-22T05:00:00.000Z');
  assert.equal(record.language.fr.race_name, 'PRIX DU MONT SAINT-MICHEL');
  assert.equal(record.language.fr.venue, 'HIPPODROME DE DEAUVILLE');
  assert.equal(record.language.en.race_name, '');
  assert.equal(record.language.ar.venue, '');
});

test('missing fields stay empty (no invented runners or results)', () => {
  const record = buildRaceRecord({
    date: '2026-12-22',
    country: 'MA',
    venue: 'CASABLANCA',
    race_number: 1,
    race_name: '',
    discipline: '',
    distance: null,
    going: '',
    race_time: '',
    runners: [],
    arrival: [],
    payouts: [],
    consensus: [],
    sources: [{ name: 'SOREC (sorec.ma)', url: 'https://www.sorec.ma/courses-hippiques/' }],
    fetched_at: '2026-12-22T05:00:00.000Z',
  });
  assert.deepEqual(record.runners, []);
  assert.deepEqual(record.arrival, []);
  assert.deepEqual(record.payouts, []);
  assert.equal(record.distance, null);
  assert.equal(record.language.fr.race_name, '');
});

test('Equidia race page fixture: runners sorted by number', () => {
  assert.equal(equidiaUrl('2026-12-22', 1, 1), 'https://www.equidia.fr/courses/2026-12-22/R1/C1');
  const runners = parseEquidiaState(fixture('equidia-2026-12-22-R1C1.html'));
  assert.equal(runners.length, 4);
  assert.deepEqual(runners.map((r) => r.number), [12, 14, 15, 17]);
  const hydromel = runners.find((r) => r.number === 17);
  assert.equal(hydromel.name, 'HYDROMEL');
  assert.equal(hydromel.jockey, 'F. OUVRIE');
  assert.equal(hydromel.trainer, 'CH. MIRANDEL');
  assert.equal(hydromel.age, 9);
  assert.equal(hydromel.sex, 'gelding');
  assert.equal(hydromel.form, '6a7a4a0a7a6a6a2a8a2a');
  assert.equal(parseEquidiaState('<html><body>no state</body></html>').length, 0);
});

test('Le Trot listing fixture: JSON-LD events', () => {
  const events = parseLetrotJsonLd(fixture('letrot-aujourdhui.html'));
  assert.equal(events.length, 2);
  assert.equal(events[0].venue, 'Cordemais');
  assert.equal(events[0].date, '2026-12-22');
  assert.equal(events[0].race_time, '2026-12-22T11:00:00.000Z');
  assert.equal(events[0].url, 'https://letrot.com/courses/qualifications/2026-12-22/4405/27091');
  assert.equal(events[1].venue, 'VINCENNES');
  assert.equal(events[1].url, 'https://letrot.com/courses/programme/2026-12-22/7500');
});

test('SOREC real page excerpt has no structured programme', () => {
  const meetings = parseSorecHtml(fixture('sorec-courses-hippiques.html'), 'https://www.sorec.ma/courses-hippiques/');
  assert.deepEqual(meetings, []);
});

test('SOREC parser only reads clear structured tables and events', () => {
  const html = `
    <html><body>
      <table>
        <tr><th>Date</th><th>Hippodrome</th><th>Réunion</th><th>Course</th><th>Heure</th></tr>
        <tr><td>2026-12-22</td><td>Casablanca</td><td>R1</td><td>Course 1</td><td>14h30</td></tr>
      </table>
      <script type="application/ld+json">
        {"@type":"Event","name":"Courses hippiques à Rabat","startDate":"2026-12-22T13:00:00+01:00","location":{"@type":"Place","name":"Rabat"}}
      </script>
    </body></html>`;
  const meetings = parseSorecHtml(html, 'https://www.sorec.ma/programme/');
  assert.equal(meetings.length, 2);
  const casa = meetings.find((m) => m.venue === 'Casablanca');
  assert.equal(casa.date, '2026-12-22');
  assert.equal(casa.races.length, 1);
  assert.equal(casa.races[0].race_number, 1);
  assert.equal(casa.races[0].runners.length, 0);
  assert.equal(casa.races[0].race_time, '14:30');
  const rabat = meetings.find((m) => m.venue === 'Rabat');
  assert.equal(rabat.date, '2026-12-22');
  assert.equal(rabat.races.length, 0);
  assert.equal(parseTimeCell('14h30', '2026-12-22'), '2026-12-22T14:30:00.000Z');
  assert.equal(parseTimeCell('', '2026-12-22'), '');
});

test('RSS fixture parses items and counts distinct press sources per horse', () => {
  const items = parseRssItems(fixture('zoneturf-rss.xml'));
  assert.equal(items.length, 5);
  assert.equal(items[0].title, 'Les top chances du mardi 22 décembre 2026');
  assert.equal(items[0].link, 'https://www.zone-turf.fr/actualite/trot/les-top-chances-du-mardi-22-decembre-2026-131203.html');
  assert.equal(parseRssItems('<html>blocked</html>').length, 0);

  const runners = [
    { number: 14, name: 'TAMYZ' },
    { number: 1, name: 'KLIFF BERE' },
    { number: 3, name: 'QUIET KING' },
    { number: 12, name: 'HERCULE DE LEAU' },
  ];
  const feeds = [
    { source: 'Zone-Turf', items },
    {
      source: 'Turfoo',
      items: [
        {
          title: 'Quinté : KLIFF BERE et Hercule de Léau sont en vue',
          description: '',
          link: 'https://www.turfoo.fr/example',
        },
      ],
    },
    { source: 'Empty Feed', items: [] },
  ];
  const consensus = buildConsensus(runners, feeds);
  const turfooLink = {
    source: 'Turfoo',
    url: 'https://www.turfoo.fr/example',
    title: 'Quinté : KLIFF BERE et Hercule de Léau sont en vue',
  };
  const zoneTurfLink = {
    source: 'Zone-Turf',
    url: 'https://www.zone-turf.fr/actualite/plat/favori-du-tierce-du-jour-tamyz-114-131202.html',
    title: 'Favori du Tiercé du jour : Tamyz (114)',
  };
  assert.deepEqual(consensus, [
    { horse: 'KLIFF BERE', number: 1, source_count: 1, sources: ['Turfoo'], links: [turfooLink] },
    { horse: 'HERCULE DE LEAU', number: 12, source_count: 1, sources: ['Turfoo'], links: [turfooLink] },
    { horse: 'TAMYZ', number: 14, source_count: 1, sources: ['Zone-Turf'], links: [zoneTurfLink] },
  ]);
  assert.deepEqual(buildPressArticles(consensus), [turfooLink, zoneTurfLink]);
  assert.equal(buildConsensus([{ number: 1, name: 'LE' }], feeds).length, 0);
});

test('press feeds use public RSS URLs and credit the new feeds', () => {
  const byName = Object.fromEntries(PRESS_FEEDS.map((f) => [f.name, f.url]));
  assert.equal(byName['Zone-Turf'], 'https://www.zone-turf.fr/rss/');
  assert.equal(byName['SOREC'], 'https://www.sorec.ma/feed/');
  assert.equal(byName['Jour de Galop'], 'https://www.jourdegalop.com/feed/');
  assert.equal(byName['Turfoo'], 'https://www.turfoo.fr/fluxrss/actualites/');
  assert.equal(byName['Turfomania'], 'https://turfomania.fr/actualites/rss.php');
});

test('dedupeSources removes duplicates', () => {
  const out = dedupeSources([
    { name: 'A', url: 'https://a.example' },
    { name: 'A', url: 'https://a.example' },
    { name: 'B', url: 'https://b.example' },
    { name: '', url: 'https://c.example' },
  ]);
  assert.deepEqual(out, [
    { name: 'A', url: 'https://a.example' },
    { name: 'B', url: 'https://b.example' },
  ]);
});

test('PMU final odds fixture: win and single-value place odds', () => {
  const odds = parsePmuFinalOdds(JSON.parse(fixture('pmu-rapports-2026-12-21-R1C1.json')));
  const winner = odds.find((o) => o.runner_number === 3);
  assert.equal(winner.win, 4.2);
  assert.equal(winner.place, 1.9);
  assert.ok(odds.some((o) => o.runner_number === 8 && o.place === 4.4));
});

const API_ITEM = {
  race_date: '2026-12-24',
  track: 'Meknès',
  race_no: 8,
  name: '',
  discipline: 'plat',
  distance: 2000,
  source_name: 'CasaCourses (casacourses.com)',
  source_url: 'https://casacourses.com/rapports-cpc/12419491',
  dividends: [{ bet_type: 'GAGNANT', amount_dh: 4, base_stake_dh: 1, amount_per_1_dh: 4 }],
  runners: [{ number: 7, name: null, finish_position: 1, odds: null }],
  missing_runners: true,
};

const fakeJson = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const API_ENV = { MAROCTURF_API_URL: 'https://marocturf.fly.dev', MAROCTURF_API_KEY: 'test-key' };

test('MarcoTurf API array maps to actor shape with runners null and dividend fields', () => {
  const record = buildMoroccoApiRecord({
    item: API_ITEM,
    fetchedAt: '2026-12-25T03:00:00.000Z',
    apiUrl: 'https://marocturf.fly.dev/api/v1/morocco/races?date=2026-12-24&days=1',
  });
  assert.equal(record.country, 'MA');
  assert.equal(record.date, '2026-12-24');
  assert.equal(record.venue, 'Meknès');
  assert.equal(record.race_number, 8);
  assert.equal(record.discipline, 'plat');
  assert.equal(record.distance, 2000);
  assert.equal(record.runners, null);
  assert.equal(record.missing_runners, true);
  assert.equal(record.missing_dividends, false);
  assert.deepEqual(record.arrival, [{ place: 1, number: 7, name: '' }]);
  assert.equal(record.dividends.length, 1);
  assert.deepEqual(record.dividends[0], {
    bet_type: 'GAGNANT',
    label: 'Gagnant',
    dividend: 4,
    dividend_per_euro: null,
    stake_base: 1,
    dividend_unit: 'Dhs',
    dividend_per_1_dh: 4,
    source: 'CasaCourses (via MarcoTurf API)',
    source_url: 'https://casacourses.com/rapports-cpc/12419491',
    raw_value: 4,
    confidence: 1,
  });
  assert.equal(record.source, 'CasaCourses (via MarcoTurf API)');
  assert.equal(record.source_url, 'https://casacourses.com/rapports-cpc/12419491');
  assert.equal(record.confidence, 0.8);
  assert.equal(record.payouts.length, 1);
});

test('MarcoTurf API call sends the key header and uses date and days', async () => {
  let seen = null;
  const result = await resolveMoroccoSource({
    dataSource: 'auto',
    env: { MAROCTURF_API_URL: 'https://marocturf.fly.dev/', MAROCTURF_API_KEY: 'test-key' },
    date: '2026-12-24',
    days: 1,
    fetchImpl: async (url, opts) => {
      seen = { url, opts };
      return fakeJson([API_ITEM]);
    },
  });
  assert.equal(result.path, 'api');
  assert.equal(result.items.length, 1);
  assert.equal(result.apiUrl, 'https://marocturf.fly.dev/api/v1/morocco/races?date=2026-12-24&days=1');
  assert.equal(seen.url, result.apiUrl);
  assert.equal(seen.opts.headers['X-API-Key'], 'test-key');
});

test('auto with no API env uses scrape and does not fetch', async () => {
  let called = false;
  const result = await resolveMoroccoSource({
    dataSource: 'auto',
    env: {},
    date: '2026-12-24',
    fetchImpl: async () => {
      called = true;
      return fakeJson([]);
    },
  });
  assert.equal(result.path, 'scrape');
  assert.equal(result.items, null);
  assert.equal(result.fallbackReason, 'env_missing');
  assert.equal(called, false);
});

test('auto falls back to scrape on 401, 429, 5xx and non-array body', async () => {
  for (const [status, body] of [[401, {}], [429, {}], [500, {}], [503, {}], [200, { error: 'not array' }]]) {
    let calls = 0;
    const result = await resolveMoroccoSource({
      dataSource: 'auto',
      env: API_ENV,
      date: '2026-12-24',
      fetchImpl: async () => {
        calls += 1;
        return fakeJson(body, status);
      },
    });
    assert.equal(result.path, 'scrape');
    assert.equal(result.items, null);
    assert.equal(calls, 1);
    assert.ok(result.fallbackReason.length > 0);
    if (status === 401) {
      assert.match(result.fallbackReason, /HTTP 401/);
      assert.equal(result.fallbackReason.includes('test-key'), false);
    }
  }
});

test('explicit api with 401 raises a clear error and does not fall back', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      resolveMoroccoSource({
        dataSource: 'api',
        env: API_ENV,
        date: '2026-12-24',
        fetchImpl: async () => {
          calls += 1;
          return fakeJson({ error: 'unauthorized' }, 401);
        },
      }),
    (err) =>
      /HTTP 401/.test(err.message) &&
      /MAROCTURF_API_KEY/.test(err.message) &&
      !err.message.includes('test-key'),
  );
  assert.equal(calls, 1);
});

test('explicit api with missing env raises a clear error', async () => {
  await assert.rejects(
    () => resolveMoroccoSource({ dataSource: 'api', env: {}, date: '2026-12-24' }),
    /MAROCTURF_API_URL and MAROCTURF_API_KEY/,
  );
});

test('explicit scrape never calls the API even with env set', async () => {
  let called = false;
  const result = await resolveMoroccoSource({
    dataSource: 'scrape',
    env: API_ENV,
    date: '2026-12-24',
    fetchImpl: async () => {
      called = true;
      return fakeJson([API_ITEM]);
    },
  });
  assert.equal(result.path, 'scrape');
  assert.equal(called, false);
});

test('CPC prices fixture: per-runner win and place prices', () => {
  const prices = parseCasacoursesCpcPrices(fixture('cpc-prices-sample.html'));
  const winner = prices.find((p) => p.runner_number === 1);
  assert.equal(winner.win_price, 1.6);
  assert.equal(winner.place_price, 1.1);
  assert.ok(prices.some((p) => p.runner_number === 8 && p.place_price === 1.1));
});
