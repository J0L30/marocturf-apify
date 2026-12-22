import { extractJsonLd } from './sorec.js';

export const LETROT_LISTING_URL = 'https://www.letrot.com/courses/aujourd-hui';
export const LETROT_SOURCE_NAME = 'Le Trot (letrot.com)';

/**
 * Parse the JSON-LD ItemList of https://www.letrot.com/courses/aujourd-hui.
 * Each ListItem holds a schema.org Event for one trot meeting:
 * venue, date, start time and meeting URL.
 */
export function parseLetrotJsonLd(html) {
  const events = [];
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node['@type'] === 'ListItem' && node.item && typeof node.item === 'object') {
      const ev = node.item;
      const types = Array.isArray(ev['@type']) ? ev['@type'] : [ev['@type']];
      if (types.includes('Event')) {
        const startDate = typeof ev.startDate === 'string' ? ev.startDate : '';
        const date = startDate.slice(0, 10);
        const venue = ev.location?.name ?? '';
        const url = node.url ?? ev.url ?? LETROT_LISTING_URL;
        const key = `${date}|${venue}|${url}`;
        if (venue && !seen.has(key)) {
          seen.add(key);
          const parsed = startDate ? new Date(startDate) : null;
          events.push({
            venue: String(venue),
            date,
            race_time: parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : '',
            url: String(url),
          });
        }
      }
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') visit(value);
    }
  };
  for (const block of extractJsonLd(html)) visit(block);
  return events;
}
