import * as cheerio from 'cheerio';
import { escapeRegex, normalizeForMatch } from '../normalize.js';

/**
 * Public press RSS feeds. If a feed blocks the request or returns no items,
 * the run records that and continues. Feed text is used only to check whether
 * a horse name is present; no article text or image is stored. Only the public
 * RSS link, the source name and the RSS title are kept for attribution.
 */
export const PRESS_FEEDS = [
  { name: 'Zone-Turf', site: 'https://www.zone-turf.fr', url: 'https://www.zone-turf.fr/rss/' },
  { name: 'SOREC', site: 'https://www.sorec.ma', url: 'https://www.sorec.ma/feed/' },
  { name: 'Jour de Galop', site: 'https://www.jourdegalop.com', url: 'https://www.jourdegalop.com/feed/' },
  {
    name: 'Le Parisien (équitation)',
    site: 'https://www.leparisien.fr',
    url: 'https://www.leparisien.fr/sports/equitation/rss.xml',
  },
  { name: 'Turfoo', site: 'https://www.turfoo.fr', url: 'https://www.turfoo.fr/fluxrss/actualites/' },
  { name: 'Turfomania', site: 'https://www.turfomania.fr', url: 'https://turfomania.fr/actualites/rss.php' },
];

/** Parse RSS 2.0 items with title, link, description and pubDate. */
export function parseRssItems(xml) {
  const text = String(xml ?? '');
  if (!/<rss[\s>]/i.test(text) && !/<item[\s>]/i.test(text)) return [];
  let $;
  try {
    $ = cheerio.load(text, { xmlMode: true });
  } catch {
    return [];
  }
  const clean = (value) => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return $('item')
    .map((_, el) => ({
      title: clean($(el).find('title').first().text()),
      link: clean($(el).find('link').first().text()),
      description: clean($(el).find('description').first().text()),
      pubDate: clean($(el).find('pubDate').first().text()),
    }))
    .get();
}

function mentionsHorse(normalizedText, normName) {
  const pattern = new RegExp(`(?:^| )${escapeRegex(normName).replace(/ /g, ' +')}(?: |$)`);
  return pattern.test(normalizedText);
}

/**
 * Count distinct public press sources that name each runner.
 * Returns one entry per named horse, with the count, the source names and the
 * public RSS links of the items that named the horse (link, source, title only).
 * The order is by count (desc), then runner number (asc).
 */
export function buildConsensus(runners, feeds) {
  const results = [];
  for (const runner of runners ?? []) {
    const normName = normalizeForMatch(runner?.name);
    if (!normName || normName.length < 4) continue;
    const sourceNames = new Set();
    const links = [];
    for (const feed of feeds ?? []) {
      const items = Array.isArray(feed?.items) ? feed.items : [];
      let named = false;
      for (const item of items) {
        const haystack = ` ${normalizeForMatch(item?.title)} ${normalizeForMatch(item?.description)} `;
        if (!mentionsHorse(haystack, normName)) continue;
        named = true;
        if (item?.link) {
          links.push({ source: feed.source, url: item.link, title: item.title ?? '' });
        }
      }
      if (named) sourceNames.add(feed.source);
    }
    if (sourceNames.size > 0) {
      const seen = new Set();
      const uniqueLinks = [];
      for (const link of links) {
        if (!link.url || seen.has(link.url)) continue;
        seen.add(link.url);
        uniqueLinks.push(link);
      }
      results.push({
        horse: runner.name,
        number: runner.number ?? null,
        source_count: sourceNames.size,
        sources: [...sourceNames].sort(),
        links: uniqueLinks,
      });
    }
  }
  return results.sort(
    (a, b) => b.source_count - a.source_count || (a.number ?? 0) - (b.number ?? 0),
  );
}

/**
 * Public RSS links that named at least one runner, with source and title only.
 * Deduplicated by URL.
 */
export function buildPressArticles(consensus) {
  const seen = new Set();
  const out = [];
  for (const entry of consensus ?? []) {
    for (const link of entry?.links ?? []) {
      if (!link?.url || seen.has(link.url)) continue;
      seen.add(link.url);
      out.push({ source: link.source ?? '', url: link.url, title: link.title ?? '' });
    }
  }
  return out;
}
