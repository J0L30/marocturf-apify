import { Actor, log } from 'apify';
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
  parsePmuFinalOdds,
  pmuParticipantsUrl,
  pmuProgrammeUrl,
  pmuRapportsUrl,
} from './sources/pmu.js';
import {
  CASACOURSES_RSS_URL,
  CASACOURSES_SOURCE_NAME,
  collectCpcEntries,
  cpcIndexUrl,
  hasSorecProgramme,
  parseCasacoursesRss,
  parseCpcDetail,
  parseCasacoursesCpcPrices,
  parseSorecProgramme,
  sorecProgrammeUrl,
} from './sources/casacourses.js';
import { EQUIDIA_SOURCE_NAME, equidiaUrl, parseEquidiaState } from './sources/equidia.js';
import {
  MAROCTURF_SOURCE_NAME,
  marocturfBaseUrl,
  marocturfRacesUrl,
  parseMarocturfRaces,
} from './sources/marocturf.js';
import { LETROT_LISTING_URL, LETROT_SOURCE_NAME, parseLetrotJsonLd } from './sources/letrot.js';
import { PRESS_FEEDS, buildConsensus, parseRssItems } from './sources/consensus.js';
import {
  buildPmuRaceRecord,
  buildRaceRecord,
  buildMarocturfMoroccoRecord,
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
  const baseDate = input.date ? String(input.date).trim() : todayISO();
  if (!isValidISODate(baseDate)) {
    throw new Error(`Invalid date "${input.date}". Use YYYY-MM-DD.`);
  }
  if (input.maxRaces !== undefined && input.maxRaces !== null && input.maxRaces !== '') {
    const n = Number(input.maxRaces);
    if (!Number.isInteger(n) || n < 1) {
      throw new Error(`Invalid maxRaces "${input.maxRaces}". Use a positive integer.`);
    }
  }
  let days = 1;
  if (input.days !== undefined && input.days !== null && input.days !== '') {
    const n = Number(input.days);
    if (!Number.isInteger(n) || n < 1 || n > 7) {
      throw new Error(`Invalid days "${input.days}". Use 1-7.`);
    }
    days = n;
  }
  const dates = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(`${baseDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    dates.push(d.toISOString().slice(0, 10));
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
  Object.assign(summary, { date: dates[0], country, include, fetched_at: fetchedAt });

  const wantFR = country === 'FR' || country === 'ALL';
  const wantMA = country === 'MA' || country === 'ALL';
  const records = [];
  // Declared before the date loop: the consensus block after the loop reads it.
  // A local declaration inside the loop threw "feedItems is not defined"
  // (dontreapetyoursef.md rule 18).
  const feedItems = [];
  const limitReached = () => maxRaces !== null && records.length >= maxRaces;

  for (const runDate of dates) {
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

    // ---- Le Trot listing ----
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

    // ---- CasaCourses (Morocco) ----
    const casaRaces = [];
    const rssKhemissetPayouts = [];
    if (wantMA) {
      const casaPages = [];
      if (include.results || include.programme) {
        try {
          const xml = await fetchText(CASACOURSES_RSS_URL, { timeoutMs: 15000 });
          const parsed = parseCasacoursesRss(xml);
          for (const r of parsed) {
            if (r.date !== runDate) continue;
            if (r.venue === 'Khémisset') rssKhemissetPayouts.push(...(r.payouts ?? []));
          }
          casaPages.push({ url: CASACOURSES_RSS_URL, ok: true, items: parsed.length });
        } catch (err) {
          casaPages.push({ url: CASACOURSES_RSS_URL, ok: false, error: errorMessage(err) });
          summary.errors.push({ source: 'casacourses', url: CASACOURSES_RSS_URL, error: errorMessage(err) });
        }
      }
      try {
        const entries = await collectCpcEntries(fetchText, runDate);
        for (const e of entries) {
          try {
            const html = await fetchText(e.url, { timeoutMs: 20000 });
            const race = parseCpcDetail(html, e.url);
            if (!race.date) race.date = e.date;
            if (!race.venue) race.venue = e.venue;
            if (!race.race_number) race.race_number = e.race_number;
            if (!race.race_time && e.time) {
              const d = race.date || e.date;
              race.race_time = d ? new Date(`${d}T${e.time}:00Z`).toISOString() : '';
            }
            // prices per runner
            const prices = parseCasacoursesCpcPrices(html);
            const priceByRunner = new Map(prices.map((p) => [p.runner_number, p]));
            race.pricesByRunner = priceByRunner;
            if (race.venue === 'Khémisset' && rssKhemissetPayouts.length) {
              const seen = new Set((race.payouts ?? []).map((p) => `${p.bet_type}|${p.dividend}`));
              for (const p of rssKhemissetPayouts) {
                const key = `${p.bet_type}|${p.dividend}`;
                if (seen.has(key)) continue;
                seen.add(key);
                race.payouts = race.payouts ?? [];
                race.payouts.push(p);
              }
              race._rss = true;
            }
            // stake base for dividends
            for (const p of race.payouts ?? []) {
              if (p.stake_base === 1 && !/GAGNANT|PLACE/i.test(p.bet_type)) {
                p.stake_base = /TIERCE|QUARTE/i.test(p.bet_type) ? 6 : 12;
                if (p.dividend !== null && p.stake_base) {
                  p.dividend_per_1_dh = p.dividend / p.stake_base;
                }
              }
            }
            casaRaces.push(race);
          } catch (err) {
            summary.errors.push({ source: 'casacourses', url: e.url, error: errorMessage(err) });
          }
        }
        casaPages.push({ url: cpcIndexUrl(0), ok: true, entries: entries.length });
      } catch (err) {
        casaPages.push({ url: cpcIndexUrl(0), ok: false, error: errorMessage(err) });
        summary.errors.push({ source: 'casacourses', url: cpcIndexUrl(0), error: errorMessage(err) });
      }
      if (hasSorecProgramme(runDate)) {
        const url = sorecProgrammeUrl(runDate);
        try {
          const html = await fetchText(url, { timeoutMs: 20000 });
          const races = parseSorecProgramme(html, url);
          for (const r of races) {
            if (!r.date) r.date = runDate;
            casaRaces.push(r);
          }
          casaPages.push({ url, ok: true, races: races.length });
        } catch (err) {
          casaPages.push({ url, ok: false, error: errorMessage(err) });
          summary.errors.push({ source: 'casacourses', url, error: errorMessage(err) });
        }
      }
      summary.casacourses = { pages: casaPages, races: casaRaces.length };
    }

    // ---- Public press RSS feeds (consensus) ----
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

    // ---- PMU races ----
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
        let dividends = [];
        let finalOddsList = [];
        if (include.results && race.is_finished) {
          const rUrl = pmuRapportsUrl(runDate, reunion.reunion_number, race.race_number);
          try {
            const rj = await fetchJson(rUrl);
            payouts = parsePmuRapports(rj);
            dividends = payouts;
            finalOddsList = parsePmuFinalOdds(rj);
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

        // merge final odds into runners
        const finalOddsMap = new Map(finalOddsList.map((o) => [o.runner_number, o]));
        runners = (runners ?? []).map((r) => ({
          ...r,
          final_odds: finalOddsMap.has(r.number)
            ? { win: finalOddsMap.get(r.number).win, place: finalOddsMap.get(r.number).place }
            : { win: null, place: null },
        }));

        const missingFinalOdds = !finalOddsList.length;
        const missingDividends = !dividends.length;

        records.push(
          buildPmuRaceRecord({
            date: runDate,
            reunion,
            race,
            runners,
            payouts,
            dividends,
            extraSources,
            fetchedAt,
          }),
        );
        const last = records[records.length - 1];
        last.missing_final_odds = missingFinalOdds;
        last.missing_dividends = missingDividends;
        last.missing_prices = true;
        // attach final_odds missing flag to runners already
      }
    }

    // ---- CasaCourses races (Morocco) ----
    const casaSeen = new Set();
    for (const race of casaRaces) {
      if (limitReached()) break;
      const venue = race.venue ?? '';
      const rn = race.race_number ?? '';
      const rt = race.race_time ?? '';
      const key = `${race.date}|${venue}|${rn}|${rt}|${race.race_name ?? ''}`;
      if (casaSeen.has(key)) continue;
      casaSeen.add(key);
      const isProgramme = hasSorecProgramme(race.date || runDate) && (race.runners !== null);
      const runners = race.runners === undefined ? null : race.runners;
      const finalRunners = isProgramme ? (runners ?? []) : (runners === null ? null : (runners.length ? runners : null));
      const missingRunnersFlag = finalRunners === null || (Array.isArray(finalRunners) && finalRunners.length === 0);
      // prices per runner
      const priceByRunner = race.pricesByRunner || new Map();
      const runnersWithPrices = (finalRunners ?? []).map((r) => {
        const p = priceByRunner.get(r.number);
        return {
          ...r,
          prices: p ? { win: p.win_price ?? null, place: p.place_price ?? null } : { win: null, place: null },
        };
      });
      const finalRunners2 = finalRunners === null ? null : runnersWithPrices;
      const pricesMissing = !priceByRunner.size;
      const dividendsMissing = !(race.payouts && race.payouts.length);

      records.push(
        buildRaceRecord({
          date: race.date || runDate,
          country: 'MA',
          venue,
          race_number: race.race_number ?? null,
          race_name: race.race_name ?? '',
          discipline: race.discipline ?? '',
          distance: race.distance ?? null,
          going: race.going ?? '',
          race_time: race.race_time ?? '',
          runners: finalRunners2,
          arrival: race.arrival ?? [],
          payouts: race.payouts ?? [],
          dividends: race.payouts ?? [],
          sources: [
            { name: CASACOURSES_SOURCE_NAME, url: race.source_url },
            ...(race._rss ? [{ name: 'CasaCourses RSS (casacourses.com)', url: CASACOURSES_RSS_URL }] : []),
          ],
          fetched_at: fetchedAt,
          language: makeLanguage({
            frRaceName: race.race_name ?? '',
            frVenue: venue,
          }),
          missing_runners: missingRunnersFlag,
          missing_odds: true,
          missing_jockey: finalRunners2 === null || (finalRunners2 ?? []).some((r) => !r?.jockey),
          missing_trainer: finalRunners2 === null || (finalRunners2 ?? []).some((r) => !r?.trainer),
          missing_consensus: true,
          missing_final_odds: true,
          missing_dividends: dividendsMissing,
          missing_prices: pricesMissing,
        }),
      );
    }
  }

  // ---- MarocTurf archive (Morocco): richer runners and dividends from our own DB ----
  if (wantMA) {
    const mtSeen = new Set(records.map((r) => `${r.date}|${r.venue}|${r.race_number}`));
    // runDate only exists inside the date loop above, so the archive fetch
    // needs its own pass over the dates. Without this the run threw
    // "runDate is not defined" and returned no Moroccan items at all.
    for (const runDate of dates) try {
      const mtUrl = marocturfRacesUrl(marocturfBaseUrl(), runDate);
      const mtHeaders = {};
      if (process.env.MAROCTURF_API_KEY) mtHeaders['X-API-Key'] = process.env.MAROCTURF_API_KEY;
      const mtJson = await fetchJson(mtUrl, { headers: mtHeaders, timeoutMs: 30000 });
      const mtRaces = parseMarocturfRaces(mtJson);
      for (const ar of mtRaces) {
        if (limitReached()) break;
        const key = `${ar.race_date || runDate}|${ar.track ?? ''}|${ar.race_no ?? ''}`;
        if (mtSeen.has(key)) continue;
        mtSeen.add(key);
        records.push(buildMarocturfMoroccoRecord({ ...ar, race_date: ar.race_date || runDate }, fetchedAt));
      }
      summary.marocturf = { url: mtUrl, races: mtRaces.length };
    } catch (err) {
      summary.errors.push({ source: 'marocturf', url: marocturfRacesUrl(marocturfBaseUrl(), runDate), error: errorMessage(err) });
      summary.marocturf = { url: marocturfRacesUrl(marocturfBaseUrl(), runDate), error: errorMessage(err) };
    }
  }

  // ---- Consensus from public press sources ----
  if (include.consensus) {
    for (const record of records) {
      record.consensus = buildConsensus(record.runners ?? [], feedItems);
      const named = new Set(record.consensus.flatMap((c) => c.sources ?? []));
      for (const feed of feedItems) {
        if (named.has(feed.source)) record.sources.push({ name: feed.source, url: feed.site });
      }
      record.sources = dedupeSources(record.sources);
    }
  }
  // null policy flags
  for (const record of records) {
    const runners = record.runners;
    const missingRunners = runners === null || (Array.isArray(runners) && runners.length === 0);
    record.missing_runners = missingRunners;
    record.missing_odds = missingRunners || (runners ?? []).some((r) => !Number.isFinite(r?.odds));
    record.missing_jockey = missingRunners || (runners ?? []).some((r) => !r?.jockey);
    record.missing_trainer = missingRunners || (runners ?? []).some((r) => !r?.trainer);
    record.missing_consensus = (record.consensus?.length ?? 0) === 0;
    // final odds missing
    if (record.country === 'FR') {
      const hasFinal = (runners ?? []).some((r) => Number.isFinite(r?.final_odds?.win));
      record.missing_final_odds = !hasFinal;
    }
    if (!Array.isArray(record.dividends) || record.dividends.length === 0) {
      record.missing_dividends = true;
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
  log.info(
    `MarocTurf: ${summary.races} race items for ${dates[0]} (FR: ${summary.by_country.FR}, MA: ${summary.by_country.MA})`,
  );
} catch (err) {
  summary.errors.push({ source: 'run', error: errorMessage(err) });
  await Actor.setValue('RUN_SUMMARY', summary).catch(() => {});
  log.error(`MarocTurf run failed: ${errorMessage(err)}`);
  throw err;
} finally {
  await Actor.exit();
}
