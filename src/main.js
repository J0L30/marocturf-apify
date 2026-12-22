import { Actor } from 'apify';
import { fetchJson, fetchText } from './http.js';
import {
  isValidISODate,
  normalizeCountryInput,
  normalizeForMatch,
  todayISO,
} from './normalize.js';
import {
  PMU_SOURCE_NAME,
  parsePmuParticipants,
  parsePmuProgramme,
  parsePmuRapports,
  pmuParticipantsUrl,
  pmuProgrammeUrl,
  pmuRapportsUrl,
} from './sources/pmu.js';
import { SOREC_PAGES, SOREC_SOURCE_NAME, parseSorecHtml } from './sources/sorec.js';
import { EQUIDIA_SOURCE_NAME, equidiaUrl, parseEquidiaState } from './sources/equidia.js';
import { LETROT_LISTING_URL, LETROT_SOURCE_NAME, parseLetrotJsonLd } from './sources/letrot.js';
import { PRESS_FEEDS, buildConsensus, parseRssItems } from './sources/consensus.js';
import {
  buildPmuRaceRecord,
  buildRaceRecord,
  dedupeSources,
  makeLanguage,
} from './build.js';

function errorMessage(err) {
  return String(err?.message ?? err);
}

await Actor.init();

const summary = {
  date: '',
  country: '',
  include: {},
  fetched_at: '',
  races: 0,
  by_country: { FR: 0, MA: 0 },
  pmu: null,
  sorec: null,
  letrot: null,
  equidia_fallback_used: 0,
  press_feeds: [],
  errors: [],
};

try {
  const input = (await Actor.getInput()) ?? {};
  const runDate = input.date ? String(input.date).trim() : todayISO();
  if (!isValidISODate(runDate)) {
    throw new Error(`Invalid date "${input.date}". Use YYYY-MM-DD.`);
  }
  if (input.maxRaces !== undefined && input.maxRaces !== null && input.maxRaces !== '') {
    const n = Number(input.maxRaces);
    if (!Number.isInteger(n) || n < 1) {
      throw new Error(`Invalid maxRaces "${input.maxRaces}". Use a positive integer.`);
    }
  }
  const country = normalizeCountryInput(input.country);
  const includeInput = input.include && typeof input.include === 'object' ? input.include : {};
  const include = {
    programme: includeInput.programme !== false,
    results: includeInput.results !== false,
    consensus: includeInput.consensus !== false,
  };
  const maxRaces =
    input.maxRaces !== undefined && input.maxRaces !== null && input.maxRaces !== ''
      ? Number(input.maxRaces)
      : null;

  const fetchedAt = new Date().toISOString();
  Object.assign(summary, { date: runDate, country, include, fetched_at: fetchedAt });

  const wantFR = country === 'FR' || country === 'ALL';
  const wantMA = country === 'MA' || country === 'ALL';
  const records = [];
  const limitReached = () => maxRaces !== null && records.length >= maxRaces;

  // ---- PMU programme (France, and Morocco when PMU lists Moroccan meetings) ----
  let pmuReunions = [];
  if (include.programme || include.results) {
    const url = pmuProgrammeUrl(runDate);
    try {
      const json = await fetchJson(url);
      pmuReunions = parsePmuProgramme(json);
      const countries = {};
      for (const r of pmuReunions) countries[r.pmu_country_code || '?'] = (countries[r.pmu_country_code || '?'] ?? 0) + 1;
      summary.pmu = { url, reunions: pmuReunions.length, countries };
    } catch (err) {
      summary.pmu = { url, error: errorMessage(err) };
      summary.errors.push({ source: 'pmu', url, error: errorMessage(err) });
    }
  }
  const selectedReunions = pmuReunions.filter(
    (r) => (r.country === 'FR' && wantFR) || (r.country === 'MA' && wantMA),
  );

  // ---- Le Trot listing (French trot meetings, source attribution) ----
  let letrotEvents = [];
  if (include.programme && wantFR) {
    try {
      const html = await fetchText(LETROT_LISTING_URL, { timeoutMs: 20000 });
      letrotEvents = parseLetrotJsonLd(html).filter((e) => e.date === runDate);
      summary.letrot = { url: LETROT_LISTING_URL, events: letrotEvents.length };
    } catch (err) {
      summary.letrot = { url: LETROT_LISTING_URL, error: errorMessage(err) };
      summary.errors.push({ source: 'letrot', url: LETROT_LISTING_URL, error: errorMessage(err) });
    }
  }

  // ---- SOREC public pages (Morocco) ----
  let sorecMeetings = [];
  if (wantMA) {
    const pages = [];
    for (const url of Object.values(SOREC_PAGES)) {
      try {
        const html = await fetchText(url, { timeoutMs: 15000 });
        const meetings = parseSorecHtml(html, url);
        sorecMeetings.push(...meetings);
        pages.push({ url, ok: true, bytes: html.length, structured_meetings: meetings.length });
      } catch (err) {
        pages.push({ url, ok: false, error: errorMessage(err) });
      }
    }
    summary.sorec = {
      pages,
      meetings: sorecMeetings.length,
      races: sorecMeetings.reduce((n, m) => n + (m.races?.length ?? 0), 0),
    };
  }

  // ---- Public press RSS feeds (consensus) ----
  const feedItems = [];
  if (include.consensus) {
    for (const feed of PRESS_FEEDS) {
      try {
        const xml = await fetchText(feed.url, { timeoutMs: 15000 });
        const items = parseRssItems(xml);
        feedItems.push({ source: feed.name, site: feed.site, items });
        summary.press_feeds.push({ name: feed.name, url: feed.url, ok: true, items: items.length });
      } catch (err) {
        summary.press_feeds.push({ name: feed.name, url: feed.url, ok: false, error: errorMessage(err) });
      }
    }
  }

  // ---- PMU races (France + Moroccan meetings listed by PMU) ----
  for (const reunion of selectedReunions) {
    for (const race of reunion.races) {
      if (limitReached()) break;
      const extraSources = [];

      let runners = [];
      if (include.programme) {
        const pUrl = pmuParticipantsUrl(runDate, reunion.reunion_number, race.race_number);
        try {
          const pj = await fetchJson(pUrl);
          runners = parsePmuParticipants(pj);
          if (runners.length) extraSources.push({ name: PMU_SOURCE_NAME, url: pUrl });
        } catch (err) {
          summary.errors.push({ source: 'pmu', url: pUrl, error: errorMessage(err) });
        }
        if (runners.length === 0) {
          const eqUrl = equidiaUrl(runDate, reunion.reunion_number, race.race_number);
          try {
            const html = await fetchText(eqUrl, { timeoutMs: 20000 });
            const eqRunners = parseEquidiaState(html);
            if (eqRunners.length) {
              runners = eqRunners;
              extraSources.push({ name: EQUIDIA_SOURCE_NAME, url: eqUrl });
              summary.equidia_fallback_used += 1;
            }
          } catch (err) {
            summary.errors.push({ source: 'equidia', url: eqUrl, error: errorMessage(err) });
          }
        }
      }

      let payouts = [];
      if (include.results && race.is_finished) {
        const rUrl = pmuRapportsUrl(runDate, reunion.reunion_number, race.race_number);
        try {
          const rj = await fetchJson(rUrl);
          payouts = parsePmuRapports(rj);
          if (payouts.length) extraSources.push({ name: PMU_SOURCE_NAME, url: rUrl });
        } catch (err) {
          summary.errors.push({ source: 'pmu', url: rUrl, error: errorMessage(err) });
        }
      }

      if (reunion.country === 'FR' && race.discipline === 'trot' && letrotEvents.length) {
        const venueKey = normalizeForMatch(reunion.venue);
        const ev = letrotEvents.find((e) => normalizeForMatch(e.venue) === venueKey);
        if (ev) extraSources.push({ name: LETROT_SOURCE_NAME, url: ev.url || LETROT_LISTING_URL });
      }

      records.push(
        buildPmuRaceRecord({
          date: runDate,
          reunion,
          race,
          runners,
          payouts,
          extraSources,
          fetchedAt,
        }),
      );
    }
  }

  // ---- SOREC races (only when a SOREC page gives structured races) ----
  for (const meeting of sorecMeetings) {
    for (const race of meeting.races ?? []) {
      if (limitReached()) break;
      const sourceUrl = meeting.source_url || SOREC_PAGES.courses;
      records.push(
        buildRaceRecord({
          date: race.date || meeting.date || runDate,
          country: 'MA',
          venue: race.venue || meeting.venue,
          race_number: race.race_number,
          race_name: race.race_name,
          discipline: race.discipline,
          distance: race.distance,
          going: race.going,
          race_time: race.race_time,
          runners: race.runners ?? [],
          arrival: [],
          payouts: [],
          sources: [{ name: SOREC_SOURCE_NAME, url: sourceUrl }],
          fetched_at: fetchedAt,
          language: makeLanguage({
            frRaceName: race.race_name,
            frVenue: meeting.venue,
            arRaceName: race.race_name_ar ?? '',
            arVenue: meeting.venue_ar ?? '',
            enRaceName: race.race_name_en ?? '',
            enVenue: meeting.venue_en ?? '',
          }),
        }),
      );
    }
  }

  // ---- Consensus from public press sources ----
  if (include.consensus) {
    for (const record of records) {
      record.consensus = buildConsensus(record.runners, feedItems);
      const named = new Set(record.consensus.flatMap((c) => c.sources ?? []));
      for (const feed of feedItems) {
        if (named.has(feed.source)) record.sources.push({ name: feed.source, url: feed.site });
      }
      record.sources = dedupeSources(record.sources);
    }
  }

  // ---- Push items ----
  for (let i = 0; i < records.length; i += 100) {
    await Actor.pushData(records.slice(i, i + 100));
  }
  for (const record of records) {
    summary.races += 1;
    summary.by_country[record.country] = (summary.by_country[record.country] ?? 0) + 1;
  }

  await Actor.setValue('RUN_SUMMARY', summary);
  Actor.log.info(
    `MarocTurf: ${summary.races} race items for ${runDate} (FR: ${summary.by_country.FR}, MA: ${summary.by_country.MA})`,
  );
} catch (err) {
  summary.errors.push({ source: 'run', error: errorMessage(err) });
  await Actor.setValue('RUN_SUMMARY', summary).catch(() => {});
  Actor.log.error(`MarocTurf run failed: ${errorMessage(err)}`);
  throw err;
} finally {
  await Actor.exit();
}
