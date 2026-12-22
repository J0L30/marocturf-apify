import * as cheerio from 'cheerio';
import { isValidISODate, normalizeForMatch, toIso } from '../normalize.js';

export const SOREC_PAGES = {
  courses: 'https://www.sorec.ma/courses-hippiques/',
  programme: 'https://www.sorec.ma/programme/',
  resultats: 'https://www.sorec.ma/resultats/',
  esorec: 'https://www.e-sorec.ma/',
};
export const SOREC_SOURCE_NAME = 'SOREC (sorec.ma)';

/** Collect every JSON-LD object on a HTML page. Invalid blocks are skipped. */
export function extractJsonLd(html) {
  const blocks = String(html ?? '').match(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  const out = [];
  for (const block of blocks ?? []) {
    const inner = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    let parsed;
    try {
      parsed = JSON.parse(inner);
    } catch {
      // Some sites (for example letrot.com) put raw newlines inside JSON strings.
      // Replacing control characters with spaces makes those blocks parseable.
      try {
        parsed = JSON.parse(inner.replace(/[\u0000-\u001f]+/g, ' '));
      } catch {
        continue;
      }
    }
    if (Array.isArray(parsed)) out.push(...parsed);
    else out.push(parsed);
  }
  return out;
}

function walkJsonLd(node, visit) {
  if (!node || typeof node !== 'object') return;
  visit(node);
  if (Array.isArray(node)) {
    for (const item of node) walkJsonLd(item, visit);
  } else {
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') walkJsonLd(value, visit);
    }
  }
}

function headerKey(cell) {
  return normalizeForMatch(cell);
}

function columnIndex(headers, patterns) {
  return headers.findIndex((h) => patterns.some((re) => re.test(h)));
}

/**
 * Conservative SOREC parser.
 * It only returns meetings or races that are clearly structured on the page:
 * - schema.org Event objects (JSON-LD) with a racecourse location and a start date
 * - HTML tables with a header row that names a racecourse and a race/reunion column
 * It never invents a runner or a result. Most SOREC pages are editorial, so an
 * empty array is the normal result.
 */
export function parseSorecHtml(html, sourceUrl = SOREC_PAGES.courses) {
  const meetings = [];
  const seen = new Set();

  const addMeeting = (meeting) => {
    const key = `${meeting.date}|${normalizeForMatch(meeting.venue)}`;
    if (!meeting.venue || seen.has(key)) return;
    seen.add(key);
    meetings.push(meeting);
  };

  // 1) JSON-LD Event objects.
  for (const root of extractJsonLd(html)) {
    walkJsonLd(root, (node) => {
      const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
      if (!types.includes('Event')) return;
      const name = String(node.name ?? '');
      const venue = node.location?.name ?? '';
      const date = typeof node.startDate === 'string' ? node.startDate.slice(0, 10) : '';
      if (!venue || !isValidISODate(date)) return;
      if (!/course|réunion|reunion|programme|hippodrome|race/i.test(name)) return;
      addMeeting({
        source: 'sorec',
        source_url: sourceUrl,
        date,
        venue: String(venue),
        venue_ar: '',
        venue_en: '',
        races: [],
      });
    });
  }

  // 2) HTML tables that look like a programme or result list.
  const $ = cheerio.load(String(html ?? ''));
  $('table').each((_, table) => {
    const rows = $(table).find('tr');
    if (rows.length < 2) return;
    const headers = $(rows[0])
      .find('th,td')
      .map((__, cell) => headerKey($(cell).text()))
      .get();
    const venueCol = columnIndex(headers, [/hippodrome|hypodrome|racecourse/]);
    const raceCol = columnIndex(headers, [/course|race|reunion/]);
    if (venueCol < 0 || raceCol < 0) return;
    const dateCol = columnIndex(headers, [/date/]);
    const nameCol = columnIndex(headers, [/nom|libell|prix|name/]);
    const timeCol = columnIndex(headers, [/heure|horaire|time|depart/]);
    const reunionCol = headers.findIndex((h) => /reunion/.test(h));

    rows.slice(1).each((__, row) => {
      const cells = $(row)
        .find('td,th')
        .map((___, cell) => $(cell).text().replace(/\s+/g, ' ').trim())
        .get();
      const venue = cells[venueCol];
      const raceCell = cells[raceCol];
      if (!venue || !raceCell) return;
      const dateCell = dateCol >= 0 ? cells[dateCol] : '';
      const date = isValidISODate(dateCell) ? dateCell : '';
      const raceNumber = Number.parseInt(raceCell.replace(/[^\d]/g, ''), 10);
      const reunionNumber = reunionCol >= 0 ? Number.parseInt(String(cells[reunionCol]).replace(/[^\d]/g, ''), 10) : NaN;
      addMeeting({
        source: 'sorec',
        source_url: sourceUrl,
        date,
        venue,
        venue_ar: '',
        venue_en: '',
        races: [],
      });
      const meeting = meetings[meetings.length - 1];
      if (meeting.races.some((r) => r.race_number === (Number.isFinite(raceNumber) ? raceNumber : null))) return;
      meeting.races.push({
        date,
        venue,
        reunion_number: Number.isFinite(reunionNumber) ? reunionNumber : null,
        race_number: Number.isFinite(raceNumber) ? raceNumber : null,
        race_name: nameCol >= 0 ? cells[nameCol] ?? '' : '',
        discipline: '',
        distance: null,
        going: '',
        race_time: timeCol >= 0 ? (parseTimeCell(cells[timeCol]) ?? '') : '',
        runners: [],
      });
    });
  });

  return meetings;
}

/** "14h50" or "14:50" -> ISO UTC string for the given day, else ''. */
export function parseTimeCell(value, dateIso = '') {
  const m = String(value ?? '').match(/^(\d{1,2})\s*[h:]\s*(\d{2})/);
  if (!m) return '';
  const hh = String(m[1]).padStart(2, '0');
  const mm = m[2];
  if (isValidISODate(dateIso)) {
    const d = new Date(`${dateIso}T${hh}:${mm}:00Z`);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  return `${hh}:${mm}`;
}

export { toIso };
