// Live smoke check (not part of `npm test` and not run in CI).
// Fetches today's (or a given) date from PMU and SOREC and prints counts.
// Usage: node scripts/live-smoke.mjs [YYYY-MM-DD]

import { fetchJson, fetchText } from '../src/http.js';
import { isValidISODate, normalizeCountryInput, todayISO } from '../src/normalize.js';
import {
  parsePmuParticipants,
  parsePmuProgramme,
  pmuParticipantsUrl,
  pmuProgrammeUrl,
} from '../src/sources/pmu.js';
import { SOREC_PAGES, parseSorecHtml } from '../src/sources/sorec.js';
import { LETROT_LISTING_URL, parseLetrotJsonLd } from '../src/sources/letrot.js';
import { PRESS_FEEDS, buildConsensus, parseRssItems } from '../src/sources/consensus.js';

const date = process.argv[2] || todayISO();
if (!isValidISODate(date)) {
  console.error(`Invalid date "${date}". Use YYYY-MM-DD.`);
  process.exit(1);
}
const country = normalizeCountryInput(process.env.SMOKE_COUNTRY || 'ALL');
console.log(`Live smoke for ${date} (country=${country})`);

// ---- PMU ----
let reunions = [];
try {
  const json = await fetchJson(pmuProgrammeUrl(date));
  reunions = parsePmuProgramme(json);
  const fr = reunions.filter((r) => r.country === 'FR');
  const ma = reunions.filter((r) => r.country === 'MA');
  console.log(
    `PMU programme: ${reunions.length} reunions (FR ${fr.length}, MA ${ma.length}), ` +
      `FR races ${fr.reduce((n, r) => n + r.races.length, 0)}, MA races ${ma.reduce((n, r) => n + r.races.length, 0)}`,
  );
  console.log('PMU countries:', [...new Set(reunions.map((r) => r.pmu_country_code || '?'))].join(', '));
  const selected = reunions.filter(
    (r) => (r.country === 'FR' && country !== 'MA') || (r.country === 'MA' && country !== 'FR'),
  );
  const first = selected.flatMap((r) => r.races.map((c) => ({ r, c }))).slice(0, 3);
  for (const { r, c } of first) {
    let runnerCount = 0;
    try {
      const pj = await fetchJson(pmuParticipantsUrl(date, r.reunion_number, c.race_number));
      runnerCount = parsePmuParticipants(pj).length;
    } catch (err) {
      console.log(`  participants error R${r.reunion_number}C${c.race_number}: ${err.message}`);
    }
    console.log(
      `  sample R${r.reunion_number}C${c.race_number} ${r.venue} "${c.race_name}" [${c.discipline}] ` +
        `runners=${runnerCount} finished=${c.is_finished}`,
    );
  }
} catch (err) {
  console.log(`PMU programme error: ${err.message}`);
}

// ---- SOREC ----
let sorecMeetings = 0;
for (const url of Object.values(SOREC_PAGES)) {
  try {
    const html = await fetchText(url, { timeoutMs: 15000 });
    const meetings = parseSorecHtml(html, url);
    sorecMeetings += meetings.length;
    console.log(`SOREC ${url}: HTTP OK, ${html.length} bytes, structured meetings=${meetings.length}`);
  } catch (err) {
    console.log(`SOREC ${url}: FAILED (${err.message})`);
  }
}
console.log(`SOREC structured meetings total: ${sorecMeetings}`);

// ---- Le Trot ----
try {
  const html = await fetchText(LETROT_LISTING_URL, { timeoutMs: 20000 });
  const events = parseLetrotJsonLd(html).filter((e) => e.date === date);
  console.log(`Le Trot listing: ${events.length} events for ${date} (${events.slice(0, 5).map((e) => e.venue).join(', ')})`);
} catch (err) {
  console.log(`Le Trot listing: FAILED (${err.message})`);
}

// ---- Press feeds + consensus sample ----
const feeds = [];
for (const feed of PRESS_FEEDS) {
  try {
    const xml = await fetchText(feed.url, { timeoutMs: 15000 });
    const items = parseRssItems(xml);
    feeds.push({ source: feed.name, site: feed.site, items });
    console.log(`Press ${feed.name}: ${items.length} items`);
  } catch (err) {
    console.log(`Press ${feed.name}: FAILED (${err.message})`);
  }
}
const firstFR = reunions.find((r) => r.country === 'FR');
if (firstFR && feeds.length) {
  try {
    const race = firstFR.races[0];
    const pj = await fetchJson(pmuParticipantsUrl(date, firstFR.reunion_number, race.race_number));
    const runners = parsePmuParticipants(pj);
    const consensus = buildConsensus(runners, feeds);
    console.log(
      `Consensus sample R${firstFR.reunion_number}C${race.race_number}: ` +
        `${consensus.length} of ${runners.length} runners named by press` +
        (consensus.length ? ` (${consensus.slice(0, 3).map((c) => `${c.horse}:${c.source_count}`).join(', ')})` : ''),
    );
  } catch (err) {
    console.log(`Consensus sample error: ${err.message}`);
  }
}
console.log('Live smoke done.');
