import * as cheerio from 'cheerio';
import { isValidISODate, normalizeForMatch } from '../normalize.js';

export const CASACOURSES_SOURCE_NAME = 'CasaCourses (casacourses.com)';
export const CASACOURSES_BASE = 'https://casacourses.com';
export const CASACOURSES_RSS_URL = 'https://casacourses.com/rss.xml';

/** Canonical track name from casacourses slug. */
export const TRACK_SLUGS = [
  { slug: 'casa-anfa', venue: 'Casablanca-Anfa' },
  { slug: 'rabat', venue: 'Rabat' },
  { slug: 'marrakech', venue: 'Marrakech' },
  { slug: 'meknes', venue: 'Meknès' },
  { slug: 'el-jadida', venue: 'El Jadida' },
  { slug: 'settat', venue: 'Settat' },
  { slug: 'khemisset', venue: 'Khémisset' },
];

export const TRACK_BY_SLUG = Object.fromEntries(TRACK_SLUGS.map((t) => [t.slug, t.venue]));
export const TRACK_BY_VENUE = Object.fromEntries(TRACK_SLUGS.map((t) => [normalizeForMatch(t.venue), t.venue]));
export const TRACK_SLUG_BY_VENUE = Object.fromEntries(TRACK_SLUGS.map((t) => [normalizeForMatch(t.venue), t.slug]));

/** True when a track name (any casing) is one of the 7 Moroccan tracks. */
export function canonicalTrack(name) {
  const key = normalizeForMatch(name);
  if (TRACK_BY_VENUE[key]) return TRACK_BY_VENUE[key];
  // aliases used on casacourses terrain/CPC pages
  if (key === 'casa' || key === 'casa anfa' || key === 'casablanca' || key === 'anfa') return 'Casablanca-Anfa';
  if (key === 'meknes') return 'Meknès';
  if (key === 'khemisset') return 'Khémisset';
  return null;
}

/** Terrain page URL for a slug. */
export function terrainUrl(slug) {
  return `${CASACOURSES_BASE}/terrain/${slug}`;
}

/** CPC index page URL. */
export function cpcIndexUrl(page = 0) {
  return `${CASACOURSES_BASE}/rapport/cpc${page > 0 ? `?page=${page}` : ''}`;
}

/** CPC detail URL already absolute or relative. */
export function cpcDetailUrl(href) {
  if (!href) return '';
  if (/^https?:/i.test(href)) return href;
  return `${CASACOURSES_BASE}${href.startsWith('/') ? '' : '/'}${href}`;
}

/** Parse "DD/MM/YYYY" or "DD-MM-YYYY" into ISO. */
export function parseFrDate(value) {
  const m = String(value ?? '').match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (!m) return '';
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3];
  const iso = `${yyyy}-${mm}-${dd}`;
  return isValidISODate(iso) ? iso : '';
}

/** Parse a money string like "1 104 Dhs" or "39,60 dhs" into a number (Dhs). */
/** Parse CPC page per-runner prices (win + place). */
export function parseCasacoursesCpcPrices(html) {
  const text = String(html ?? '');
  const winByRunner = new Map();
  const placeByRunner = new Map();
  // win
  const winBlock = text.match(/Gagnant pour 1DH<\/h3>([\s\S]*?)(?=Placé pour 1 DH|Jumelé|Écurie|Remboursé|Note:|$)/i);
  if (winBlock) {
    const m = winBlock[1].match(/field-gagnant[^>]*>[\s\S]*?field-item even">\s*(\d+)\s*<\/div>[\s\S]*?<div class="montant">\s*([\d\s,\.]+?)\s*dhs<\/div>/i);
    if (m) {
      const num = Number(m[1]);
      const price = parseMoney(m[2] + ' dhs');
      if (Number.isFinite(num) && price !== null) winByRunner.set(num, price);
    }
  }
  // place
  const placeBlock = text.match(/Placé pour 1 DH<\/h3>([\s\S]*?)(?=Jumelé|Écurie|Remboursé|Note:|$)/i);
  if (placeBlock) {
    for (const m of placeBlock[1].matchAll(/field-place[^>]*>[\s\S]*?field-item even">\s*(\d+)\s*<\/div>[\s\S]*?<div class="montant">\s*([\d\s,\.]+?)\s*dhs<\/div>/gi)) {
      const num = Number(m[1]);
      const price = parseMoney(m[2] + ' dhs');
      if (Number.isFinite(num) && price !== null) placeByRunner.set(num, price);
    }
  }
  const runners = new Set([...winByRunner.keys(), ...placeByRunner.keys()]);
  const out = [];
  for (const num of runners) {
    out.push({
      runner_number: num,
      number: num,
      win_price: winByRunner.has(num) ? winByRunner.get(num) : null,
      place_price: placeByRunner.has(num) ? placeByRunner.get(num) : null,
      win: winByRunner.has(num) ? winByRunner.get(num) : null,
      place: placeByRunner.has(num) ? placeByRunner.get(num) : null,
    });
  }
  return out;
}
export const parseCpcPrices = parseCasacoursesCpcPrices;

export function parseMoney(value) {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  const m = s.match(/([\d\s]+)(?:[,\.](\d+))?\s*(?:dhs|dh|DHS)?/i);
  if (!m) return null;
  const intPart = m[1].replace(/\s/g, '');
  if (!intPart) return null;
  const dec = m[2] ? `.${m[2]}` : '';
  const n = Number(`${intPart}${dec}`);
  return Number.isFinite(n) ? n : null;
}

/** Stake base (DH) per payout label for casacourses RSS Moroccan payouts. */
export function stakeBaseForLabel(label) {
  const l = String(label ?? '').toLowerCase();
  if (l.includes('ordre')) return 12;
  return 6;
}

/** Parse the casacourses RSS for Moroccan (SOREC) races.
 *  Returns one entry per RSS item whose title names a Moroccan track. */
export function parseCasacoursesRss(xml) {
  const text = String(xml ?? '');
  if (!/<rss[\s>]/i.test(text) && !/<item[\s>]/i.test(text)) return [];
  let $;
  try {
    $ = cheerio.load(text, { xmlMode: true });
  } catch {
    return [];
  }
  const out = [];
  $('item').each((_, el) => {
    const title = String($(el).find('title').first().text()).replace(/\s+/g, ' ').trim();
    // title like "Quinté+ - Khemisset  du Mercredi, 23 Décembre, 2026"
    const trackMatch = title.match(/-\s*(.+?)\s+du\s+/i);
    const trackRaw = trackMatch ? trackMatch[1].trim() : '';
    const venue = canonicalTrack(trackRaw);
    if (!venue) return;
    const dateMatch = title.match(/du\s+\w+,\s*(\d{1,2})\s+(\w+),?\s*(\d{4})/i);
    // simpler: find dd/mm in description coursetype
    const descRaw = $(el).find('description').first().text();
    // date from desc "Quinté+ de Khemisset du 23/12/26"
    const dmatch = descRaw.match(/du\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    let date = '';
    if (dmatch) {
      let y = dmatch[3];
      if (y.length === 2) y = `20${y}`;
      date = `${y}-${dmatch[2].padStart(2, '0')}-${dmatch[1].padStart(2, '0')}`;
      if (!isValidISODate(date)) date = '';
    }
    if (!date) {
      // try title date words? fallback none
    }

    // arrival numbers from field-arrivee ... field-numero textformatter-list
    const arrival = [];
    const arriveeSection = descRaw.match(/Arrivée:?\s*(.*?)(?=Ordre:|Désordre:|Bonus|$)/is);
    // parse numbers from field-numero blocks in descHtml unescaped
    const unescaped = descRaw;
    const numMatches = [...unescaped.matchAll(/textformatter-list[^>]*>\s*(\d+)\s*<\/div>/gi)];
    // arrival numbers are the first group before Ordre section; collect until we hit ordre
    const beforeOrdre = unescaped.split(/Ordre:/i)[0];
    const arrNums = [...beforeOrdre.matchAll(/textformatter-list[^>]*>\s*(\d+)\s*<\/div>/gi)].map((m) => Number(m[1]));
    arrNums.forEach((n, i) => {
      if (Number.isFinite(n)) arrival.push({ place: i + 1, number: n, name: '' });
    });

    // payouts
    const payouts = [];
    const fields = [
      { re: /Ordre:?\s*&nbsp;?\s*<\/h2>.*?<div class="field-item even">\s*([^<]+)/is, bet: 'ORDRE', label: 'Ordre' },
    ];
    // generic: find "Label: ... X Dhs" sections
    const sectionRe = /(Ordre|Désordre|Bonus\s*4|Bonus\s*3|Nota):?\s*&nbsp;<\/h2>.*?<div class="field-item even">\s*(.*?)\s*<\/div>/gis;
    for (const m of unescaped.matchAll(sectionRe)) {
      const rawLabel = m[1].replace(/\s+/g, ' ').trim();
      const valueText = m[2].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const dividend = parseMoney(valueText);
      if (dividend === null) continue;
      // Nota may be text like "Ordre néant" not money; skip non-numeric
      if (/néant|neant/i.test(valueText) && dividend === null) continue;
      const label = rawLabel.replace(/\s+/g, ' ');
      const bet = label.toUpperCase().replace(/\s+/g, '_');
      const sb = stakeBaseForLabel(label);
      payouts.push({
        bet_type: bet,
        label,
        dividend,
        dividend_per_euro: null,
        stake_base: sb,
        dividend_unit: 'Dhs',
        dividend_per_1_dh: sb ? dividend / sb : dividend,
        source: 'CasaCourses RSS (casacourses.com)',
        source_url: CASACOURSES_RSS_URL,
        raw_value: valueText,
        confidence: 1,
      });
    }
    // Nota text: if present as text, add a payout? The user wants Nota. If no money, add nota as label with dividend null? We'll add a payout entry with dividend null only if nota text present and not already added.
    if (!payouts.some((p) => p.label === 'Nota')) {
      const notaMatch = unescaped.match(/Nota:?\s*&nbsp;<\/h2>.*?<div class="field-item even">\s*(.*?)\s*<\/div>/is);
      if (notaMatch) {
        const txt = notaMatch[1].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        if (txt) {
          payouts.push({
            bet_type: 'NOTA',
            label: 'Nota',
            dividend: null,
            dividend_per_euro: null,
            stake_base: null,
            dividend_unit: 'Dhs',
            dividend_per_1_dh: null,
            note: txt,
            source: 'CasaCourses RSS (casacourses.com)',
            source_url: CASACOURSES_RSS_URL,
            raw_value: txt,
            confidence: 0.5,
          });
        }
      }
    }

    const betType = /Quinté/i.test(title) ? 'Quinté+' : /Quarté/i.test(title) ? 'Quarté' : /Tiercé/i.test(title) ? 'Tiercé' : '';
    out.push({
      source_url: `${CASACOURSES_BASE}/rss.xml`,
      date,
      venue,
      race_number: null,
      race_name: betType,
      discipline: '',
      distance: null,
      going: '',
      race_time: '',
      runners: null,
      arrival,
      payouts,
      bet_type: betType,
      link: $(el).find('link').first().text().trim(),
    });
  });
  return out;
}

/** Crawl CPC index pages and collect Moroccan race entries for a given date.
 *  Returns array of {url, venue, date, time, race_number, reunion_number}. */
export async function collectCpcEntries(fetchText, runDate, maxPages = 12) {
  const entries = [];
  const seen = new Set();
  const addEntry = (url, venue, date, time, raceNum, reunion) => {
    const key = url;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({ url, venue, date, time, race_number: raceNum, reunion_number: reunion });
  };
  // terrain pages (per track)
  for (const t of TRACK_SLUGS) {
    try {
      const html = await fetchText(terrainUrl(t.slug), { timeoutMs: 20000 });
      // collect titles and links in document order, then pair
      const titleRe = /CPC\s*-\s*(.+?)\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2}):(\d{2})\s*-\s*Réunion\s*(\d+)\s*-\s*Course\s*(\d+)/gi;
      const titles = [...html.matchAll(titleRe)].map((m) => ({
        trackRaw: m[1].trim(),
        dd: m[2], mm: m[3], yyyy: m[4],
        hh: m[5], mi: m[6],
        reunion: m[7], raceNum: m[8],
      }));
      const links = [...html.matchAll(/href="(\/rapports-cpc\/\d+)"/g)].map((m) => m[1]);
      const n = Math.min(titles.length, links.length);
      for (let i = 0; i < n; i++) {
        const ti = titles[i];
        const venue = canonicalTrack(ti.trackRaw);
        if (!venue || venue !== t.venue) continue;
        const dd = ti.dd.padStart(2, '0');
        const mm = ti.mm.padStart(2, '0');
        const date = `${ti.yyyy}-${mm}-${dd}`;
        if (!isValidISODate(date) || date !== runDate) continue;
        const time = `${ti.hh.padStart(2, '0')}:${ti.mi}`;
        const reunion = Number(ti.reunion);
        const raceNum = Number(ti.raceNum);
        addEntry(cpcDetailUrl(links[i]), venue, date, time, raceNum, reunion);
      }
    } catch {
      // ignore
    }
  }
  for (let page = 0; page < maxPages; page++) {
    let html;
    try {
      html = await fetchText(cpcIndexUrl(page), { timeoutMs: 20000 });
    } catch {
      break;
    }
    const $ = cheerio.load(html);
    $('a').each((_, a) => {
      const href = $(a).attr('href') || '';
      if (!/\/rapports-cpc\/\d+/.test(href)) return;
      const text = $(a).text().replace(/\s+/g, ' ').trim();
      const m = text.match(/CPC\s*-\s*(.+?)\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2}):(\d{2})\s*-\s*Réunion\s*(\d+)\s*-\s*Course\s*(\d+)/i);
      if (!m) return;
      const trackRaw = m[1].trim();
      const venue = canonicalTrack(trackRaw);
      if (!venue) return;
      const dd = m[2].padStart(2, '0');
      const mm = m[3].padStart(2, '0');
      const yyyy = m[4];
      const date = `${yyyy}-${mm}-${dd}`;
      if (!isValidISODate(date)) return;
      if (date !== runDate) return;
      const time = `${m[5].padStart(2, '0')}:${m[6]}`;
      const reunion = Number(m[7]);
      const raceNum = Number(m[8]);
      const url = cpcDetailUrl(href);
      addEntry(url, venue, date, time, raceNum, reunion);
    });
    // stop if the page's dates are all older than runDate
    const pageDates = [];
    $('a').each((_, a) => {
      const text = $(a).text().replace(/\s+/g, ' ').trim();
      const m = text.match(/CPC\s*-\s*.+?\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
      if (m) {
        const dd = m[1].padStart(2, '0');
        const mm = m[2].padStart(2, '0');
        const yyyy = m[3];
        pageDates.push(`${yyyy}-${mm}-${dd}`);
      }
    });
    const oldest = pageDates.sort()[0];
    if (oldest && oldest < runDate) {
      // reached older dates; still need finish this page (already collected), then stop
      break;
    }
    if (page > 0 && oldest && oldest < runDate) break;
  }
  return entries;
}

/** Parse a CPC detail page into a race object. */
export function parseCpcDetail(html, url) {
  const $ = cheerio.load(String(html ?? ''));
  let title = '';
  $('h1, h2, title').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (!title && /CPC\s*-/.test(t)) title = t;
  });
  if (!title) title = $('title').text().replace(/\s+/g, ' ').trim();
  // title: "CPC - Khemisset - 23/12/2026 - 14:45 - Réunion 9 - Course 3"
  const m = title.match(/CPC\s*-\s*(.+?)\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2}):(\d{2})\s*-\s*Réunion\s*(\d+)\s*-\s*Course\s*(\d+)/i);
  let venue = '';
  let date = '';
  let time = '';
  let reunion = null;
  let raceNum = null;
  if (m) {
    venue = canonicalTrack(m[1].trim()) || m[1].trim();
    const dd = m[2].padStart(2, '0');
    const mm = m[3].padStart(2, '0');
    const yyyy = m[4];
    date = `${yyyy}-${mm}-${dd}`;
    if (!isValidISODate(date)) date = '';
    time = `${m[5].padStart(2, '0')}:${m[6]}`;
    reunion = Number(m[7]);
    raceNum = Number(m[8]);
  }
  const race_time = date && time ? new Date(`${date}T${time}:00Z`).toISOString() : (time ? time : '');

  // arrival from "Placé pour 1 DH" numbers in order
  const arrival = [];
  const placedNumbers = [];
  // Find the placed section
  const placedSection = html.match(/Placé pour 1 DH<\/h3>[\s\S]*?(?=Jumelé|Écurie|Remboursé|Note:|$)/i);
  if (placedSection) {
    for (const mm2 of placedSection[0].matchAll(/field-place[^>]*>[\s\S]*?field-item even">\s*(\d+)\s*<\/div>/gi)) {
      placedNumbers.push(Number(mm2[1]));
    }
  }
  // fallback: any field-place-1dh number
  if (placedNumbers.length === 0) {
    for (const mm2 of html.matchAll(/field-name-field-place[^>]*>[\s\S]*?field-item even">\s*(\d+)\s*<\/div>/gi)) {
      placedNumbers.push(Number(mm2[1]));
    }
  }
  placedNumbers.forEach((n, i) => {
    if (Number.isFinite(n)) arrival.push({ place: i + 1, number: n, name: '' });
  });

  // payouts
  const payouts = [];
  // Gagnant pour 1DH: winner number + dividend
  const gagnantMatch = html.match(/Gagnant pour 1DH<\/h3>[\s\S]*?field-gagnant[^>]*>[\s\S]*?field-item even">\s*(\d+)\s*<\/div>[\s\S]*?<div class="montant">\s*([\d\s,\.]+?)\s*dhs<\/div>/i);
  if (gagnantMatch) {
    const num = Number(gagnantMatch[1]);
    const div = parseMoney(gagnantMatch[2] + ' dhs');
    if (div !== null) {
      payouts.push({
        bet_type: 'GAGNANT',
        label: 'Gagnant',
        dividend: div,
        dividend_per_euro: null,
        stake_base: 1,
        dividend_unit: 'Dhs',
        dividend_per_1_dh: div,
        combination: String(num),
        source: CASACOURSES_SOURCE_NAME,
        source_url: url,
        raw_value: `${gagnantMatch[2].replace(/\s+/g, ' ').trim()} dhs`,
        confidence: 1,
      });
    }
  }

  // Placé pour 1 DH: each entry number + dividend
  const placedBlock = html.match(/Placé pour 1 DH<\/h3>([\s\S]*?)(?=Jumelé|Écurie|Remboursé|Note:|$)/i);
  if (placedBlock) {
    const re = /field-place[^>]*>[\s\S]*?field-item even">\s*(\d+)\s*<\/div>[\s\S]*?<div class="montant">\s*([\d\s,\.]+?)\s*dhs<\/div>/gi;
    for (const mm2 of placedBlock[1].matchAll(re)) {
      const div = parseMoney(mm2[2] + ' dhs');
      if (div === null) continue;
      payouts.push({
        bet_type: 'PLACE',
        label: 'Placé',
        dividend: div,
        dividend_per_euro: null,
        stake_base: 1,
        dividend_unit: 'Dhs',
        dividend_per_1_dh: div,
        combination: mm2[1],
        source: CASACOURSES_SOURCE_NAME,
        source_url: url,
        raw_value: `${String(mm2[2]).replace(/\s+/g, ' ').trim()} dhs`,
        confidence: 1,
      });
    }
  }

  // Jumelé G
  const jgBlock = html.match(/Jumelé G<\/h3>([\s\S]*?)(?=Jumelé P|Écurie|Remboursé|Note:|$)/i);
  if (jgBlock) {
    const re = /field-jumel-gagnant[^>]*>[\s\S]*?field-item even">\s*([\d\-]+)\s*<\/div>[\s\S]*?<div class="montant">\s*([\d\s,\.]+?)\s*dhs<\/div>/gi;
    for (const mm2 of jgBlock[1].matchAll(re)) {
      const div = parseMoney(mm2[2] + ' dhs');
      if (div === null) continue;
      payouts.push({
        bet_type: 'JUMELE_GAGNANT',
        label: 'Jumelé Gagnant',
        dividend: div,
        dividend_per_euro: null,
        stake_base: 1,
        dividend_unit: 'Dhs',
        dividend_per_1_dh: div,
        combination: mm2[1],
        source: CASACOURSES_SOURCE_NAME,
        source_url: url,
        raw_value: `${String(mm2[2]).replace(/\s+/g, ' ').trim()} dhs`,
        confidence: 1,
      });
    }
  }

  // Jumelé P
  const jpBlock = html.match(/Jumelé P<\/h3>([\s\S]*?)(?=Écurie|Remboursé|Note:|$)/i);
  if (jpBlock) {
    const re = /field-jumele-place[^>]*>[\s\S]*?field-item even">\s*([\d\-]+)\s*<\/div>[\s\S]*?<div class="montant">\s*([\d\s,\.]+?)\s*dhs<\/div>/gi;
    for (const mm2 of jpBlock[1].matchAll(re)) {
      const div = parseMoney(mm2[2] + ' dhs');
      if (div === null) continue;
      payouts.push({
        bet_type: 'JUMELE_PLACE',
        label: 'Jumelé Placé',
        dividend: div,
        dividend_per_euro: null,
        stake_base: 1,
        dividend_unit: 'Dhs',
        dividend_per_1_dh: div,
        combination: mm2[1],
        source: CASACOURSES_SOURCE_NAME,
        source_url: url,
        raw_value: `${String(mm2[2]).replace(/\s+/g, ' ').trim()} dhs`,
        confidence: 1,
      });
    }
  }

  // Trio from Note
  const noteMatch = html.match(/Note:?\s*&nbsp;?<\/h2>[\s\S]*?<div class="field-item even">\s*(.*?)\s*<\/div>/is);
  if (noteMatch) {
    const noteText = noteMatch[1].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const trioMatch = noteText.match(/trio\s+(?:ordre\s+)?rapports?\s+pour\s+1dh\s*:\s*([\d\-]+)\s*:\s*([\d\s,\.]+)\s*dhs/i);
    if (trioMatch) {
      const div = parseMoney(trioMatch[2] + ' dhs');
      if (div !== null) {
        payouts.push({
          bet_type: 'TRIO',
          label: 'Trio Ordre',
          dividend: div,
          dividend_per_euro: null,
          stake_base: 1,
          dividend_unit: 'Dhs',
          dividend_per_1_dh: div,
          combination: trioMatch[1],
          source: CASACOURSES_SOURCE_NAME,
          source_url: url,
          raw_value: `${String(trioMatch[2]).replace(/\s+/g, ' ').trim()} dhs`,
          confidence: 1,
        });
      }
    }
  }

  return {
    source_url: url,
    date,
    venue,
    reunion_number: reunion,
    race_number: raceNum,
    race_name: '',
    discipline: '',
    distance: null,
    going: '',
    race_time: race_time,
    runners: null,
    arrival,
    payouts,
  };
}

/** Parse SOREC programme page (casacourses) for a given date.
 *  Returns array of race objects with runners. */
export function parseSorecProgramme(html, sourceUrl) {
  const $ = cheerio.load(String(html ?? ''));
  const title = $('title').text().replace(/\s+/g, ' ').trim();
  const dateMatch = title.match(/Réunion du\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
  let date = '';
  if (dateMatch) {
    const dd = dateMatch[1].padStart(2, '0');
    const mm = dateMatch[2].padStart(2, '0');
    const yyyy = dateMatch[3];
    date = `${yyyy}-${mm}-${dd}`;
    if (!isValidISODate(date)) date = '';
  }
  // race titles in order
  const raceTitles = [];
  $('body').find('*').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    const m = t.match(/^-\s*(.+?)\s*-\s*.+?Distance\s*:\s*(\d+)\s*m\s*$/i);
    if (m && !raceTitles.some((r) => r.title === m[1] && r.distance === Number(m[2]))) {
      // ensure element is a leaf-ish (not containing tables)
      if ($(el).find('table').length === 0) {
        raceTitles.push({ title: m[1].trim(), distance: Number(m[2]), raw: t });
      }
    }
  });
  // tables in order
  const tables = $('table').toArray();
  const races = [];
  const n = Math.min(raceTitles.length, tables.length);
  for (let i = 0; i < n; i++) {
    const rt = raceTitles[i];
    const table = tables[i];
    const runners = parseProgrammeTable($, table);
    // breed from raw title condition? keep race-level breed null
    races.push({
      source_url: sourceUrl,
      date,
      venue: '',
      race_number: null,
      race_name: rt.title,
      discipline: 'plat',
      distance: rt.distance,
      going: '',
      race_time: '',
      runners,
      arrival: [],
      payouts: [],
    });
  }
  return races;
}

function parseProgrammeTable($, table) {
  const rows = $(table).find('tr');
  if (rows.length < 2) return [];
  const headers = $(rows[0]).find('th,td').map((_, c) => $(c).text().replace(/\s+/g, ' ').trim().toLowerCase()).get();
  const idx = (names) => headers.findIndex((h) => names.some((n) => h.includes(n)));
  const numCol = idx(['n° pmu', 'n pmu', 'numero']);
  const chevalCol = idx(['cheval']);
  const jockeyCol = idx(['jockey']);
  const trainerCol = idx(['entraineur', 'entraineur']);
  const poidsCol = idx(['poids']);
  const out = [];
  rows.slice(1).each((_, row) => {
    const cells = $(row).find('td,th').map((__, c) => $(c).text().replace(/\s+/g, ' ').trim()).get();
    if (cells.length === 0) return;
    const numRaw = numCol >= 0 ? cells[numCol] : '';
    const num = Number(String(numRaw).replace(/[^\d]/g, ''));
    const chevalRaw = chevalCol >= 0 ? cells[chevalCol] : '';
    const parsed = parseChevalCell(chevalRaw);
    const jockey = jockeyCol >= 0 ? cells[jockeyCol] ?? '' : '';
    const trainer = trainerCol >= 0 ? cells[trainerCol] ?? '' : '';
    const poidsRaw = poidsCol >= 0 ? cells[poidsCol] : '';
    const weight = Number(String(poidsRaw).replace(/[^\d.]/g, ''));
    if (!parsed.name && !Number.isFinite(num)) return;
    out.push({
      number: Number.isFinite(num) ? num : null,
      name: parsed.name,
      age: parsed.age,
      sex: parsed.sex,
      weight: Number.isFinite(weight) ? weight : null,
      jockey,
      trainer,
      form: '',
      odds: null,
      breed: parsed.breed,
    });
  });
  return out;
}

function parseChevalCell(raw) {
  // "OLIAK M.AB. 5 ans" or "OLIAK M.AB. 5 ans"
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^(.+?)\s+([MFH])\.([A-Z0-9.]+)\.?\s+(\d+)\s*ans$/i);
  if (m) {
    return {
      name: m[1].trim(),
      sex: m[2].toUpperCase() === 'M' ? 'male' : m[2].toUpperCase() === 'F' ? 'female' : 'gelding',
      breed: mapBreedCode(m[3]),
      age: Number(m[4]),
    };
  }
  // fallback: name + age
  const m2 = s.match(/^(.+?)\s+(\d+)\s*ans$/i);
  if (m2) {
    return { name: m2[1].trim(), sex: '', breed: '', age: Number(m2[2]) };
  }
  return { name: s, sex: '', breed: '', age: null };
}

function mapBreedCode(code) {
  const c = String(code ?? '').toUpperCase().replace(/\./g, '');
  const map = {
    AB: 'Arabe Barbe',
    PSAR: 'Pur Sang Arabe',
    PS: 'Pur Sang',
    AA: 'Arabe',
    AA1: 'Arabe',
    PSAA: 'Pur Sang Arabe',
  };
  return map[c] ?? (c ? c : '');
}

/** SOREC programme page URL on casacourses for a date (if exists). */
export function sorecProgrammeUrl(dateIso) {
  const [y, m, d] = dateIso.split('-');
  const dd = d;
  const mm = m;
  const yyyy = y;
  const compact = `${dd}${mm}${yyyy}`;
  return `${CASACOURSES_BASE}/content/programme-sorec-des-courses-marocaines-reunion-du-${compact}`;
}

/** Check if a date is within the known SOREC programme range (27 Sep - 2 Oct 2026). */
export function hasSorecProgramme(dateIso) {
  return dateIso >= '2026-09-27' && dateIso <= '2026-10-02';
}
